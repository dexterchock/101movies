import { toSimplifiedChinese } from "../../src/zhSimp.js";
import { TMDB_BASE_URL } from "./tmdbConfig.js";

const NAME_SEPARATORS = /[\s·•・.\-_'’]+/g;

function normalizePersonName(name: string): string {
  return toSimplifiedChinese(name.normalize("NFKC"))
    .toLowerCase()
    .replace(NAME_SEPARATORS, "");
}

function scorePersonName(name: string, query: string): number {
  const normalized = normalizePersonName(name);
  if (normalized === query) return 3;
  if (normalized.startsWith(query)) return 2;
  return name.split(NAME_SEPARATORS).some((part) =>
    normalizePersonName(part).startsWith(query)
  ) ? 1 : 0;
}

export async function searchTmdbPersonCredits(
  query: string,
  apiKey: string
): Promise<{ items: any[]; matched: boolean; requestCount: number }> {
  let requestCount = 0;
  const empty = () => ({ items: [], matched: false, requestCount });
  const normalized = normalizePersonName(query);
  const minLength = /[\u4e00-\u9fff]/.test(normalized) ? 2 : 4;
  if (!apiKey || normalized.length < minLength) return empty();

  // One deadline for the entire branch, leaving time for the existing VOD probes.
  const signal = AbortSignal.timeout(2400);
  const request = async (path: string): Promise<any | null> => {
    if (signal.aborted) return null;
    requestCount++;
    try {
      const res = await fetch(
        `${TMDB_BASE_URL}${path}${path.includes("?") ? "&" : "?"}language=zh-CN&api_key=${apiKey}`,
        { signal }
      );
      return res.ok ? await res.json() : null;
    } catch {
      return null;
    }
  };

  const data = await request(
    `/search/person?query=${encodeURIComponent(toSimplifiedChinese(query.trim()))}&include_adult=false`
  );
  if (!Array.isArray(data?.results)) return empty();

  const scoreNames = (names: string[]) => Math.max(
    0,
    ...names.filter(Boolean).map((name) => scorePersonName(name, normalized))
  );
  const candidates = data.results
    .filter((person: any) => person && typeof person.id === "number" && !person.adult)
    .map((person: any) => ({
      person,
      score: scoreNames([person.name, person.original_name]),
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 2);

  if (!candidates.some((candidate) => candidate.score === 3)) {
    await Promise.all(candidates.map(async (candidate) => {
      const details = await request(`/person/${candidate.person.id}`);
      candidate.score = Math.max(candidate.score, scoreNames([
        details?.name,
        details?.original_name,
        ...(Array.isArray(details?.also_known_as) ? details.also_known_as : []),
      ]));
    }));
  }

  candidates.sort((a, b) => b.score - a.score ||
    (Number(b.person.popularity) || 0) - (Number(a.person.popularity) || 0));
  const selected = candidates[0];
  if (!selected?.score) return empty();

  const credits = await request(`/person/${selected.person.id}/combined_credits`);
  const rawItems = credits
    ? [
        ...(Array.isArray(credits.cast) ? credits.cast : []),
        ...(Array.isArray(credits.crew) ? credits.crew : []),
      ]
    : selected.person.known_for || [];
  const items = new Map<string, any>();
  for (const item of rawItems) {
    if (
      !item || typeof item.id !== "number" || item.adult ||
      (item.media_type !== "movie" && item.media_type !== "tv") ||
      item.department === "Thanks" || item.job === "Thanks" || item.character === "Thanks"
    ) continue;
    const key = `${item.media_type}:${item.id}`;
    if (!items.has(key)) items.set(key, item);
  }

  return { items: Array.from(items.values()), matched: true, requestCount };
}
