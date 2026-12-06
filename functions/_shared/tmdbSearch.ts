import {
  TMDB_BASE_URL,
  filterReleasedMedia,
  getTmdbKey,
} from "./tmdb.js";
import { searchTmdbPersonCredits } from "./tmdbPersonSearch.js";
import {
  filterItemsByServerAvailability,
  hasJapaneseOrKoreanScript,
  isChineseTitle,
  parseSeasonInfo,
  resolveFallbackParentTitlesFromVod,
  toSimplifiedChinese,
} from "./tvboxService.js";

export function extractTrailingYear(rawQuery: string): {
  cleanTitle: string;
  targetYear?: string;
} {
  const trimmed = rawQuery.trim();
  const match = trimmed.match(/^(.*?)\s*[（(]?((?:19|20)\d{2})[)）]?\s*$/);
  if (!match) return { cleanTitle: trimmed };
  const candidateTitle = match[1].replace(/[:：\-\s]+$/, "").trim();
  if (!candidateTitle || /^\d+$/.test(candidateTitle)) {
    return { cleanTitle: trimmed };
  }
  return { cleanTitle: candidateTitle, targetYear: match[2] };
}

function computeTitleRelevance(
  item: any,
  query: string,
  cleanQuery: string
): number {
  const titles = [
    item.title,
    item.name,
    item.zh_title,
    item.original_title,
    item.original_name,
  ]
    .filter(Boolean)
    .map((s) => toSimplifiedChinese(String(s)).toLowerCase().trim());

  const q = toSimplifiedChinese(query).toLowerCase().trim();
  const cleanQ = toSimplifiedChinese(cleanQuery).toLowerCase().trim();
  const normQ = q.replace(/[:：\s\-_]/g, "");
  const normCleanQ = cleanQ.replace(/[:：\s\-_]/g, "");

  const hasExactTitle = titles.some((t) => {
    const normT = t.replace(/[:：\s\-_]/g, "");
    return normT === normQ || (Boolean(normCleanQ) && normT === normCleanQ);
  });

  const startsWithQuery = titles.some((t) => {
    const normT = t.replace(/[:：\s\-_]/g, "");
    return normT.startsWith(normQ) || (normCleanQ && normT.startsWith(normCleanQ));
  });

  const containsQuery = titles.some((t) => {
    const normT = t.replace(/[:：\s\-_]/g, "");
    return normT.includes(normQ) || (normCleanQ && normT.includes(normCleanQ));
  });

  return hasExactTitle ? 2000 : startsWithQuery ? 1000 : containsQuery ? 600 : 0;
}

export function computeSearchRelevance(
  item: any,
  query: string,
  cleanQuery: string,
  targetYear?: string
): number {
  let score = computeTitleRelevance(item, query, cleanQuery);
  if (!score) {
    if (item.fromZhSearch) {
      score += 350;
    } else if (typeof item.overview === "string" && item.overview) {
      const overviewLower = item.overview.toLowerCase();
      const q = toSimplifiedChinese(query).toLowerCase().trim();
      const cleanQ = toSimplifiedChinese(cleanQuery).toLowerCase().trim();
      if (overviewLower.includes(q) || (cleanQ && overviewLower.includes(cleanQ))) {
        score += 150;
      }
    }
  }

  score += Math.min(Number(item.popularity) || 0, 200) * 1.5;
  score += Math.min(Number(item.vote_count) || 0, 10000) * 0.03;

  const itemYearStr = String(
    item.release_date || item.first_air_date || ""
  ).slice(0, 4);
  if (targetYear && itemYearStr === targetYear) {
    score += 500;
  }
  const year = Number(itemYearStr);
  if (year >= 2000) {
    score += 50;
  }

  return score;
}

function normalizeSearchCandidate(item: any, zhTitle?: string, enTitle?: string): any {
  const title = item.title || item.name || "";
  const original = enTitle || item.original_title || item.original_name || title;
  return {
    ...item,
    title: item.title !== undefined ? original || item.title : undefined,
    name: item.name !== undefined ? original || item.name : undefined,
    zh_title: zhTitle || (isChineseTitle(title) ? toSimplifiedChinese(title.trim()) : undefined),
  };
}

function mergePersonCandidates(
  titleItems: any[],
  personItems: any[],
  query: string,
  cleanQuery: string,
  targetYear?: string
): any[] {
  if (personItems.length === 0) return filterReleasedMedia(titleItems, 1).slice(0, 26);

  const keyOf = (item: any) => `${item.media_type}:${item.id}`;
  const candidates = new Map(titleItems.map((item) => [keyOf(item), item]));
  const personKeys = new Set<string>();
  for (const item of personItems) {
    const key = keyOf(item);
    personKeys.add(key);
    const normalized = normalizeSearchCandidate(item);
    const existing = candidates.get(key);
    candidates.set(key, existing ? {
      ...normalized,
      ...existing,
      zh_title: existing.zh_title || normalized.zh_title,
    } : normalized);
  }

  const released = filterReleasedMedia(Array.from(candidates.values()), 1).sort(
    (a, b) => computeSearchRelevance(b, query, cleanQuery, targetYear) -
      computeSearchRelevance(a, query, cleanQuery, targetYear)
  );
  const exact: any[] = [];
  const direct: any[] = [];
  const related: any[] = [];
  for (const item of released) {
    const titleScore = computeTitleRelevance(item, query, cleanQuery);
    if (titleScore === 2000) {
      exact.push(item);
    } else {
      if (personKeys.has(keyOf(item))) related.push(item);
      if (titleScore > 0) direct.push(item);
    }
  }

  const ordered = new Map<string, any>();
  const add = (items: any[]) => {
    for (const item of items) ordered.set(keyOf(item), item);
  };
  add(exact);
  // Keep title hits visible even when a person has hundreds of credits.
  for (let i = 0; i < Math.max(Math.ceil(related.length / 3), direct.length); i++) {
    add(related.slice(i * 3, i * 3 + 3));
    if (direct[i]) add([direct[i]]);
  }
  add(released);
  return Array.from(ordered.values()).slice(0, 26);
}

async function fetchAndScoreTmdbCandidates(
  fetchConfigs: { url: string; isZh: boolean }[],
  query: string,
  cleanQuery: string,
  isZhQuery: boolean,
  targetYear?: string
): Promise<any[]> {
  const responses = await Promise.allSettled<any>(
    fetchConfigs.map((cfg) =>
      fetch(cfg.url, { signal: AbortSignal.timeout(4500) }).then((r) => r.json())
    )
  );

  const zhMap = new Map<string, string>();
  const enMap = new Map<string, string>();
  const rawCandidateMap = new Map<string, any>();

  responses.forEach((res, i) => {
    if (res.status !== "fulfilled" || !Array.isArray(res.value?.results)) return;
    const isFromZhEndpoint = fetchConfigs[i].isZh;

    for (const item of res.value.results) {
      if (!item || typeof item.id !== "number") continue;
      if (item.media_type !== "movie" && item.media_type !== "tv") continue;

      const key = `${item.media_type}:${item.id}`;
      const t = item.title || item.name;
      if (t) {
        if (isChineseTitle(t)) {
          zhMap.set(key, toSimplifiedChinese(t.trim()));
        } else if (
          (!isFromZhEndpoint || !hasJapaneseOrKoreanScript(t)) &&
          !enMap.has(key)
        ) {
          enMap.set(key, t.trim());
        }
      }

      if (!rawCandidateMap.has(key)) {
        rawCandidateMap.set(key, {
          ...item,
          fromZhSearch: isFromZhEndpoint,
        });
      } else if (isFromZhEndpoint) {
        rawCandidateMap.get(key).fromZhSearch = true;
      }
    }
  });

  const rawResults: any[] = [];
  for (const item of rawCandidateMap.values()) {
    const key = `${item.media_type}:${item.id}`;
    const zhTitle =
      zhMap.get(key) ||
      (isZhQuery && isChineseTitle(String(item.title || item.name || ""))
        ? toSimplifiedChinese(item.title || item.name)
        : undefined);
    const enTitle =
      enMap.get(key) ||
      item.original_title ||
      item.original_name ||
      item.title ||
      item.name;

    rawResults.push(normalizeSearchCandidate(item, zhTitle, enTitle));
  }

  rawResults.sort(
    (a, b) =>
      computeSearchRelevance(b, query, cleanQuery, targetYear) -
      computeSearchRelevance(a, query, cleanQuery, targetYear)
  );

  return rawResults;
}

export async function searchTmdbWithVodAvailability(
  query: string,
  apiKey: string
): Promise<any[]> {
  if (!query || !apiKey) return [];

  const isZhQuery = /[\u4e00-\u9fff]/.test(query);
  const simpQuery = isZhQuery ? toSimplifiedChinese(query) : query;
  const cleanQuery = query.replace(/[:：]+$/, "").trim();
  const { cleanTitle: yearStrippedTitle, targetYear } =
    extractTrailingYear(cleanQuery);
  const effectiveCleanQuery =
    targetYear && yearStrippedTitle ? yearStrippedTitle : cleanQuery;
  const compactQuery = effectiveCleanQuery.replace(/[:：\s]+/g, "").trim();

  const fetchConfigs: { url: string; isZh: boolean }[] = [
    {
      url: `${TMDB_BASE_URL}/search/multi?query=${encodeURIComponent(query)}&page=1&api_key=${apiKey}`,
      isZh: false,
    },
    {
      url: `${TMDB_BASE_URL}/search/multi?query=${encodeURIComponent(query)}&page=2&api_key=${apiKey}`,
      isZh: false,
    },
    {
      url: `${TMDB_BASE_URL}/search/multi?query=${encodeURIComponent(query)}&page=1&language=zh-CN&api_key=${apiKey}`,
      isZh: true,
    },
    {
      url: `${TMDB_BASE_URL}/search/multi?query=${encodeURIComponent(query)}&page=2&language=zh-CN&api_key=${apiKey}`,
      isZh: true,
    },
  ];

  if (isZhQuery) {
    fetchConfigs.push({
      url: `${TMDB_BASE_URL}/search/multi?query=${encodeURIComponent(query)}&page=3&language=zh-CN&api_key=${apiKey}`,
      isZh: true,
    });
    if (simpQuery && simpQuery !== query) {
      fetchConfigs.push({
        url: `${TMDB_BASE_URL}/search/multi?query=${encodeURIComponent(simpQuery)}&page=1&language=zh-CN&api_key=${apiKey}`,
        isZh: true,
      });
    }
  }

  if (effectiveCleanQuery && effectiveCleanQuery !== query) {
    fetchConfigs.push(
      {
        url: `${TMDB_BASE_URL}/search/multi?query=${encodeURIComponent(effectiveCleanQuery)}&page=1&api_key=${apiKey}`,
        isZh: false,
      },
      {
        url: `${TMDB_BASE_URL}/search/multi?query=${encodeURIComponent(effectiveCleanQuery)}&page=1&language=zh-CN&api_key=${apiKey}`,
        isZh: true,
      }
    );
  }

  const shouldProbeCompact =
    isZhQuery ||
    /[:：]/.test(effectiveCleanQuery) ||
    /[a-z]\s+\d|\d\s+[a-z]/i.test(effectiveCleanQuery);
  if (
    shouldProbeCompact &&
    compactQuery &&
    compactQuery !== query &&
    compactQuery !== effectiveCleanQuery
  ) {
    fetchConfigs.push(
      {
        url: `${TMDB_BASE_URL}/search/multi?query=${encodeURIComponent(compactQuery)}&page=1&api_key=${apiKey}`,
        isZh: false,
      },
      {
        url: `${TMDB_BASE_URL}/search/multi?query=${encodeURIComponent(compactQuery)}&page=1&language=zh-CN&api_key=${apiKey}`,
        isZh: true,
      }
    );
  }

  const seasonBaseQuery = parseSeasonInfo(effectiveCleanQuery).baseTitle;
  if (
    seasonBaseQuery &&
    seasonBaseQuery.length >= 2 &&
    seasonBaseQuery !== query &&
    seasonBaseQuery !== effectiveCleanQuery &&
    seasonBaseQuery !== compactQuery
  ) {
    const seasonIsZh = /[\u4e00-\u9fff]/.test(seasonBaseQuery);
    fetchConfigs.push({
      url: `${TMDB_BASE_URL}/search/multi?query=${encodeURIComponent(seasonBaseQuery)}${
        seasonIsZh ? "&language=zh-CN" : ""
      }&page=1&api_key=${apiKey}`,
      isZh: seasonIsZh,
    });
  }

  const [rawResults, personResult] = await Promise.all([
    fetchAndScoreTmdbCandidates(
      fetchConfigs,
      simpQuery,
      effectiveCleanQuery,
      isZhQuery,
      targetYear
    ),
    searchTmdbPersonCredits(effectiveCleanQuery, apiKey),
  ]);

  const releasedCandidates = mergePersonCandidates(
    rawResults,
    personResult.items,
    simpQuery,
    effectiveCleanQuery,
    targetYear
  );
  // Share one subrequest budget across pass 1 and fallback pass 2 to stay under Cloudflare's 50-subrequest limit
  const searchBudget = { used: personResult.requestCount, max: 30 };
  let verified = await filterItemsByServerAvailability(
    releasedCandidates,
    "movie",
    apiKey,
    12,
    searchBudget
  );

  if (
    !personResult.matched &&
    verified.length === 0 &&
    releasedCandidates.length <= 10 &&
    searchBudget.used + 3 <= searchBudget.max
  ) {
    searchBudget.used += 3;
    const fallbackTitles = await resolveFallbackParentTitlesFromVod(
      effectiveCleanQuery
    );
    if (fallbackTitles.length > 0) {
      const primaryFallback = fallbackTitles[0];
      const fallbackConfigs = fallbackTitles.slice(0, 1).flatMap((ft) => [
        {
          url: `${TMDB_BASE_URL}/search/multi?query=${encodeURIComponent(ft)}&page=1&api_key=${apiKey}`,
          isZh: false,
        },
        {
          url: `${TMDB_BASE_URL}/search/multi?query=${encodeURIComponent(ft)}&page=1&language=zh-CN&api_key=${apiKey}`,
          isZh: true,
        },
      ]);
      const fallbackRaw = await fetchAndScoreTmdbCandidates(
        fallbackConfigs,
        primaryFallback,
        primaryFallback,
        true
      );
      const fallbackReleased = filterReleasedMedia(fallbackRaw, 1).slice(0, 6);
      if (fallbackReleased.length > 0) {
        verified = await filterItemsByServerAvailability(
          fallbackReleased,
          "movie",
          apiKey,
          12,
          searchBudget
        );
      }
    }
  }

  return verified;
}

export { getTmdbKey };
