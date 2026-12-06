import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { searchTmdbWithVodAvailability } from "../functions/_shared/tmdbSearch.js";
import { setConfiguredVodSites } from "../functions/_shared/tvboxService.js";

let nextId = 10000;
function movie(title: string, overrides: Record<string, any> = {}) {
  return {
    id: nextId++,
    media_type: "movie",
    title,
    original_title: title,
    original_language: "zh",
    origin_country: ["CN"],
    poster_path: "/poster.jpg",
    release_date: "2000-01-01",
    vote_average: 7,
    vote_count: 100,
    popularity: 10,
    adult: false,
    ...overrides,
  };
}

function setupSearch(t: TestContext, options: {
  titles?: any[] | ((url: URL) => any[]);
  people?: any[];
  details?: Record<string, any>;
  credits?: any;
  vod?: any[];
  backupVod?: any[];
  personError?: boolean;
}) {
  const requests: URL[] = [];
  const unexpected: string[] = [];
  const vodItems = options.vod || [];
  setConfiguredVodSites([
    { id: "test", name: "Test", api: "https://vod.test/api.php", fromConfig: "Test", fastProbe: true },
    ...(options.backupVod ? [
      { id: "backup", name: "Backup", api: "https://backup.vod.test/api.php", fromConfig: "Test", fastProbe: true },
    ] : []),
  ]);
  t.after(() => {
    setConfiguredVodSites([]);
    assert.deepEqual(unexpected, []);
  });
  t.mock.method(globalThis, "fetch", async (input: string) => {
    const url = new URL(input);
    requests.push(url);
    if (url.hostname === "vod.test" || url.hostname === "backup.vod.test") {
      const items = url.hostname === "vod.test" ? vodItems : options.backupVod || [];
      return Response.json({ pagecount: 1, list: items.map((item) => ({
        vod_id: item.id,
        vod_name: item.vod_name || item.title || item.name,
        vod_year: (item.release_date || item.first_air_date || "").slice(0, 4),
        vod_area: item.vod_area || "中国大陆",
        vod_lang: "国语",
        type_name: item.media_type === "tv" ? "国产剧" : "剧情片",
        vod_play_from: "test",
        vod_play_url: "正片$https://video.test/movie.m3u8",
      })) });
    }
    if (url.pathname === "/3/search/multi") {
      return Response.json({ results: typeof options.titles === "function"
        ? options.titles(url) : options.titles || [] });
    }
    if (url.pathname === "/3/search/person") {
      return options.personError ? new Response(null, { status: 503 })
        : Response.json({ results: options.people || [] });
    }
    if (/\/person\/\d+\/combined_credits$/.test(url.pathname)) {
      return options.credits instanceof Response ? options.credits
        : Response.json(options.credits || { cast: [], crew: [] });
    }
    const personId = url.pathname.match(/\/person\/(\d+)$/)?.[1];
    if (personId) return Response.json(options.details?.[personId] || {});
    const mediaId = url.pathname.match(/\/(?:movie|tv)\/(\d+)$/)?.[1];
    if (mediaId) {
      return Response.json(vodItems.find((item) => String(item.id) === mediaId) || {});
    }
    unexpected.push(url.href);
    return new Response(null, { status: 404 });
  });
  return requests;
}

test("returns both actor credits and titles containing the actor's name", async (t) => {
  const acted = movie("警察故事");
  const title = movie("成龙历险记", { media_type: "tv", name: "成龙历险记" });
  const requests = setupSearch(t, {
    titles: [title], people: [{ id: 1, name: "成龙" }],
    credits: { cast: [acted] }, vod: [acted, title],
  });
  const result = await searchTmdbWithVodAvailability("成龙", "test-key");
  assert.deepEqual(new Set(result.map((item) => item.id)), new Set([acted.id, title.id]));
  assert.ok(requests.filter((url) => url.hostname === "vod.test")
    .every((url) => url.searchParams.get("wd") !== "成龙"));
});

test("a full title does not expand a person mentioned in that title", async (t) => {
  const title = movie("成龙历险记");
  const requests = setupSearch(t, {
    titles: [title], people: [{ id: 1, name: "成龙" }],
    details: { "1": { name: "成龙", also_known_as: ["Jackie Chan"] } },
    credits: { cast: [movie("警察故事")] }, vod: [title],
  });
  const result = await searchTmdbWithVodAvailability("成龙历险记", "test-key");
  assert.deepEqual(result.map((item) => item.id), [title.id]);
  assert.ok(!requests.some((url) => url.pathname.endsWith("/combined_credits")));
});

test("searches directors and producers through the same shared path", async (t) => {
  const directed = movie("导演作品");
  const produced = movie("制片作品");
  setupSearch(t, {
    people: [{ id: 2, name: "周星驰" }],
    credits: { cast: [], crew: [
      { ...directed, job: "Director" }, { ...produced, job: "Producer" },
    ] }, vod: [directed, produced],
  });
  const result = await searchTmdbWithVodAvailability("周星驰", "test-key");
  assert.deepEqual(new Set(result.map((item) => item.id)), new Set([directed.id, produced.id]));
});

test("deduplicates overlapping title and person hits without conflating movie and TV ids", async (t) => {
  const film = movie("成龙作品");
  const tv = movie("人物剧集", { id: film.id, media_type: "tv", name: "人物剧集" });
  setupSearch(t, {
    titles: [film], people: [{ id: 1, name: "成龙" }],
    credits: { cast: [film, tv], crew: [{ ...film, job: "Director" }] }, vod: [film, tv],
  });
  const result = await searchTmdbWithVodAvailability("成龙", "test-key");
  assert.deepEqual(new Set(result.map((item) => `${item.media_type}:${item.id}`)),
    new Set([`movie:${film.id}`, `tv:${film.id}`]));
  assert.equal(result.length, 2);
});

test("keeps direct title matches visible when a person has many popular works", async (t) => {
  const title = movie("成龙历险记", { popularity: 1, vote_count: 1 });
  const works = Array.from({ length: 70 }, (_, i) => movie(`人物作品${i}`, {
    popularity: 200, vote_count: 10000,
  }));
  setupSearch(t, {
    titles: [title], people: [{ id: 1, name: "成龙" }],
    credits: { cast: works }, vod: [...works, title],
  });
  const result = await searchTmdbWithVodAvailability("成龙", "test-key");
  assert.equal(result.length, 20);
  assert.ok(result.findIndex((item) => item.id === title.id) >= 0);
  assert.ok(result.findIndex((item) => item.id === title.id) < 4);
});

test("keeps an exact title first even when the query is also a person's name", async (t) => {
  const title = movie("成龙");
  const acted = movie("警察故事", { popularity: 200, vote_count: 10000 });
  setupSearch(t, {
    titles: [title], people: [{ id: 1, name: "成龙" }],
    credits: { cast: [acted] }, vod: [title, acted],
  });
  const result = await searchTmdbWithVodAvailability("成龙", "test-key");
  assert.deepEqual(result.map((item) => item.id), [title.id, acted.id]);
});

for (const titleName of ["成龙", "成龙历险记"]) {
  test(`keeps ${titleName} visible when lower-ranked person works are already cached`, async (t) => {
    const title = movie(titleName);
    const works = Array.from({ length: 20 }, (_, i) => movie(`合作作品${i}`));
    setupSearch(t, {
      titles: (url) => url.searchParams.get("query") === "成龙" ? [title] : [],
      people: [{ id: 1, name: "周星驰" }, { id: 2, name: "成龙" }],
      credits: { cast: works }, vod: [...works, title],
    });
    assert.equal((await searchTmdbWithVodAvailability("周星驰", "test-key")).length, 20);

    const result = await searchTmdbWithVodAvailability("成龙", "test-key");
    assert.equal(result.length, 20);
    assert.ok(result.findIndex((item) => item.id === title.id) >= 0);
    assert.ok(result.findIndex((item) => item.id === title.id) < 4);
  });
}

test("checks the backup source for an earlier title before returning cached person works", async (t) => {
  const title = movie("成龙");
  const works = Array.from({ length: 20 }, (_, i) => movie(`备用合作作品${i}`));
  const requests = setupSearch(t, {
    titles: (url) => url.searchParams.get("query") === "成龙" ? [title] : [],
    people: [{ id: 1, name: "周星驰" }, { id: 2, name: "成龙" }],
    credits: { cast: works }, vod: works, backupVod: [title],
  });
  assert.equal((await searchTmdbWithVodAvailability("周星驰", "test-key")).length, 20);

  const result = await searchTmdbWithVodAvailability("成龙", "test-key");
  assert.equal(result.length, 20);
  assert.equal(result[0].id, title.id);
  assert.ok(requests.some((url) => url.hostname === "backup.vod.test"));
});

test("filters unreleased, unscored, missing-poster and unavailable person works", async (t) => {
  const available = movie("正常作品");
  const missing = movie("无片源作品");
  const invalid = [
    movie("未来作品", { release_date: "2099-01-01" }),
    movie("无海报作品", { poster_path: null }),
    movie("无评分作品", { vote_count: 0 }),
  ];
  setupSearch(t, {
    people: [{ id: 1, name: "成龙" }],
    credits: { cast: [available, missing, ...invalid] }, vod: [available, ...invalid],
  });
  const result = await searchTmdbWithVodAvailability("成龙", "test-key");
  assert.deepEqual(result.map((item) => item.id), [available.id]);
});

test("retains normal title results if the person API fails", async (t) => {
  const title = movie("成龙历险记");
  setupSearch(t, { titles: [title], personError: true, vod: [title] });
  assert.deepEqual((await searchTmdbWithVodAvailability("成龙", "test-key"))
    .map((item) => item.id), [title.id]);
});

test("uses known_for on a confirmed person's credits failure", async (t) => {
  const acted = movie("警察故事");
  setupSearch(t, {
    people: [{ id: 1, name: "成龙", known_for: [acted] }],
    credits: new Response(null, { status: 503 }), vod: [acted],
  });
  assert.deepEqual((await searchTmdbWithVodAvailability("成龙", "test-key"))
    .map((item) => item.id), [acted.id]);
});

test("does not send a confirmed name to the title fallback when no works are found", async (t) => {
  const requests = setupSearch(t, { people: [{ id: 1, name: "成龙" }] });
  assert.deepEqual(await searchTmdbWithVodAvailability("成龙", "test-key"), []);
  assert.ok(!requests.some((url) => url.hostname === "vod.test"));
});

test("preserves existing title and year ranking", async (t) => {
  const older = movie("电影", { release_date: "1990-01-01" });
  const target = movie("电影", { release_date: "2000-01-01" });
  setupSearch(t, { titles: [older, target], vod: [older, target] });
  const result = await searchTmdbWithVodAvailability("电影 2000", "test-key");
  assert.deepEqual(result.map((item) => item.id), [target.id, older.id]);
});

test("preserves the VOD parent-title fallback for title searches", async (t) => {
  const title = movie("仙侠：前传");
  const requests = setupSearch(t, {
    titles: (url) => url.searchParams.get("query") === "仙侠：前传" ? [title] : [],
    vod: [title],
  });
  assert.deepEqual((await searchTmdbWithVodAvailability("仙侠", "test-key"))
    .map((item) => item.id), [title.id]);
  assert.ok(requests.some((url) => url.hostname === "vod.test" && url.searchParams.get("wd") === "仙侠"));
});

test("charges all person requests against the existing probe budget", async (t) => {
  const works = Array.from({ length: 40 }, (_, i) => movie(`预算作品${i}`));
  const requests = setupSearch(t, {
    people: [{ id: 1, name: "Other One" }, { id: 2, name: "Other Two" }],
    details: { "2": { also_known_as: ["星爷"] } },
    credits: { crew: works.map((item) => ({ ...item, job: "Producer" })) },
  });
  await searchTmdbWithVodAvailability("星爷", "test-key");
  const personRequests = requests.filter((url) => url.pathname.includes("/person"));
  assert.equal(personRequests.length, 4);
  const charged = requests.filter((url) => url.pathname !== "/3/search/multi");
  assert.ok(charged.length > 20);
  assert.ok(charged.length <= 30);
});

test("retains original titles and region constraints for person works", async (t) => {
  const allowed = movie("警察故事", {
    original_title: "Police Story", original_language: "cn", origin_country: ["HK"],
    vod_name: "Police Story", vod_area: "中国香港",
  });
  const wrongRegion = movie("同名电影", {
    original_language: "en", origin_country: ["US"], vod_area: "中国大陆",
  });
  setupSearch(t, {
    people: [{ id: 1, name: "成龙" }],
    credits: { cast: [allowed, wrongRegion] }, vod: [allowed, wrongRegion],
  });
  const result = await searchTmdbWithVodAvailability("成龙", "test-key");
  assert.deepEqual(result.map((item) => item.id), [allowed.id]);
  assert.equal(result[0].zh_title, "警察故事");
  assert.ok(!("searchRank" in result[0]) && !("personSource" in result[0]));
});
