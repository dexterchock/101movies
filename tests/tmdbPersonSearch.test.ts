import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { searchTmdbPersonCredits } from "../functions/_shared/tmdbPersonSearch.js";

function mockTmdb(t: TestContext, respond: (url: URL) => unknown) {
  const requests: { url: URL; signal?: AbortSignal }[] = [];
  t.mock.method(globalThis, "fetch", async (input: string, init?: RequestInit) => {
    const url = new URL(input);
    requests.push({ url, signal: init?.signal });
    init?.signal?.throwIfAborted();
    const data = await respond(url);
    return data instanceof Response ? data : Response.json(data);
  });
  return requests;
}

const movie = {
  id: 100,
  media_type: "movie",
  title: "警察故事",
  original_title: "警察故事",
  original_language: "cn",
  poster_path: "/police-story.jpg",
  release_date: "1985-12-14",
  vote_count: 1000,
  vote_average: 7.5,
  popularity: 30,
  adult: false,
};

test("expands an actor's credits without looking up an already matched name", async (t) => {
  const requests = mockTmdb(t, (url) => {
    if (url.pathname.endsWith("/search/person")) {
      assert.equal(url.searchParams.get("query"), "成龙");
      return { results: [{ id: 1, name: "成龙", known_for_department: "Acting" }] };
    }
    assert.equal(url.pathname, "/3/person/1/combined_credits");
    assert.equal(url.searchParams.get("language"), "zh-CN");
    return { cast: [movie], crew: [] };
  });

  const result = await searchTmdbPersonCredits("成龙", "test-key");
  assert.deepEqual(result.items, [movie]);
  assert.equal(result.matched, true);
  assert.equal(result.requestCount, 2);
  assert.equal(requests.length, 2);
});

for (const job of ["Director", "Producer", "Screenplay"]) {
  test(`includes ${job} works even if the person has no cast credits`, async (t) => {
    mockTmdb(t, (url) => url.pathname.endsWith("/search/person")
      ? { results: [{ id: 2, name: "幕后人物", known_for_department: "Production" }] }
      : { cast: [], crew: [{ ...movie, job }] });

    const result = await searchTmdbPersonCredits("幕后人物", "test-key");
    assert.deepEqual(result.items.map((item) => item.id), [movie.id]);
  });
}

test("normalizes traditional Chinese and name separators", async (t) => {
  mockTmdb(t, (url) => url.pathname.endsWith("/search/person")
    ? { results: [{ id: 3, name: "周星驰" }] }
    : { cast: [movie] });
  assert.equal((await searchTmdbPersonCredits("周星馳", "test-key")).matched, true);
});

test("accepts a sufficiently long name prefix", async (t) => {
  mockTmdb(t, (url) => url.pathname.endsWith("/search/person")
    ? { results: [{ id: 4, name: "Christopher Nolan" }] }
    : url.pathname.endsWith("/combined_credits")
    ? { crew: [movie] }
    : { also_known_as: [] });
  assert.equal((await searchTmdbPersonCredits("CHRISTOPHER", "test-key")).matched, true);
});

test("accepts a surname at a name boundary", async (t) => {
  mockTmdb(t, (url) => url.pathname.endsWith("/search/person")
    ? { results: [{ id: 4, name: "克里斯托弗·诺兰" }] }
    : url.pathname.endsWith("/combined_credits")
    ? { crew: [movie] }
    : { also_known_as: [] });
  assert.equal((await searchTmdbPersonCredits("诺兰", "test-key")).matched, true);
});

test("confirms a registered alias using person details", async (t) => {
  const requests = mockTmdb(t, (url) => {
    if (url.pathname.endsWith("/search/person")) {
      return { results: [{ id: 5, name: "周星驰", original_name: "Stephen Chow" }] };
    }
    if (url.pathname.endsWith("/combined_credits")) return { cast: [movie] };
    return { name: "周星驰", also_known_as: ["星爷"] };
  });
  const result = await searchTmdbPersonCredits("星爷", "test-key");
  assert.equal(result.matched, true);
  assert.equal(result.requestCount, 3);
  assert.equal(requests.length, 3);
});

test("does not expand a person whose name is only part of a longer title", async (t) => {
  const requests = mockTmdb(t, (url) => {
    assert.ok(!url.pathname.endsWith("/combined_credits"));
    return url.pathname.endsWith("/search/person")
      ? { results: [{ id: 1, name: "成龙" }] }
      : { name: "成龙", also_known_as: ["Jackie Chan"] };
  });
  const result = await searchTmdbPersonCredits("成龙历险记", "test-key");
  assert.equal(result.matched, false);
  assert.deepEqual(result.items, []);
  assert.equal(requests.length, 2);
});

test("ignores single-character and short Latin queries", async (t) => {
  const requests = mockTmdb(t, () => assert.fail("unexpected request"));
  for (const query of ["成", "Jo", "", "   "]) {
    assert.equal((await searchTmdbPersonCredits(query, "test-key")).matched, false);
  }
  assert.equal(requests.length, 0);
});

test("prefers an exact name over a popular prefix match and expands only one person", async (t) => {
  const requests = mockTmdb(t, (url) => {
    if (url.pathname.endsWith("/search/person")) {
      return { results: [
        { id: 6, name: "成龙二世", popularity: 100 },
        { id: 1, name: "成龙", popularity: 10 },
      ] };
    }
    assert.equal(url.pathname, "/3/person/1/combined_credits");
    return { cast: [movie] };
  });
  assert.equal((await searchTmdbPersonCredits("成龙", "test-key")).matched, true);
  assert.equal(requests.length, 2);
});

test("checks returned names before limiting candidates for detail requests", async (t) => {
  const requests = mockTmdb(t, (url) => {
    if (url.pathname.endsWith("/search/person")) {
      return { results: [
        { id: 6, name: "成龙二世", popularity: 100 },
        { id: 7, name: "Other Person", popularity: 90 },
        { id: 1, name: "成龙", popularity: 10 },
      ] };
    }
    return url.pathname === "/3/person/1/combined_credits" ? { cast: [movie] } : {};
  });
  const result = await searchTmdbPersonCredits("成龙", "test-key");
  assert.equal(result.matched, true);
  assert.deepEqual(result.items, [movie]);
  assert.equal(result.requestCount, 2);
  assert.equal(requests.length, 2);
});

test("checks at most two aliases and bounds the total requests to four", async (t) => {
  const requests = mockTmdb(t, (url) => {
    if (url.pathname.endsWith("/search/person")) {
      return { results: [1, 2, 3].map((id) => ({ id, name: `Other ${id}` })) };
    }
    if (url.pathname.endsWith("/combined_credits")) return { crew: [movie] };
    assert.ok(!url.pathname.includes("/person/3"));
    return { also_known_as: url.pathname.endsWith("/2") ? ["星爷"] : [] };
  });
  const result = await searchTmdbPersonCredits("星爷", "test-key");
  assert.equal(result.matched, true);
  assert.equal(result.requestCount, 4);
  assert.equal(requests.length, 4);
});

test("prefers an exact alias over another person's name prefix", async (t) => {
  mockTmdb(t, (url) => {
    if (url.pathname.endsWith("/search/person")) {
      return { results: [
        { id: 1, name: "星爷二世", popularity: 100 },
        { id: 2, name: "周星驰", popularity: 10 },
      ] };
    }
    if (url.pathname.endsWith("/combined_credits")) {
      return { cast: [url.pathname.includes("/person/2/") ? movie : { ...movie, id: 101 }] };
    }
    return url.pathname.endsWith("/2")
      ? { name: "周星驰", also_known_as: ["星爷"] } : { name: "星爷二世" };
  });
  const result = await searchTmdbPersonCredits("星爷", "test-key");
  assert.deepEqual(result.items, [movie]);
  assert.equal(result.requestCount, 4);
});

test("deduplicates cast and crew by media type and id and filters unrelated credits", async (t) => {
  const tv = { ...movie, media_type: "tv", name: "电视剧" };
  mockTmdb(t, (url) => url.pathname.endsWith("/search/person")
    ? { results: [{ id: 1, name: "成龙" }] }
    : { cast: [movie, tv], crew: [
      { ...movie, job: "Director" },
      { ...movie, id: 101, job: "Thanks" },
      { ...movie, id: 102, adult: true },
      { ...movie, id: 103, media_type: "person" },
    ] });
  const result = await searchTmdbPersonCredits("成龙", "test-key");
  assert.deepEqual(result.items.map((item) => `${item.media_type}:${item.id}`), ["movie:100", "tv:100"]);
  assert.equal(result.items[0].original_title, movie.original_title);
  assert.equal(result.items[0].original_language, "cn");
});

test("falls back to known_for only after confirming the person", async (t) => {
  mockTmdb(t, (url) => url.pathname.endsWith("/search/person")
    ? { results: [{ id: 1, name: "成龙", known_for: [movie] }] }
    : new Response(null, { status: 503 }));
  const result = await searchTmdbPersonCredits("成龙", "test-key");
  assert.equal(result.matched, true);
  assert.deepEqual(result.items, [movie]);
  assert.equal(result.requestCount, 2);
});

test("isolates person lookup failures", async (t) => {
  mockTmdb(t, () => { throw new Error("upstream unavailable"); });
  const result = await searchTmdbPersonCredits("成龙", "test-key");
  assert.deepEqual(result, { items: [], matched: false, requestCount: 1 });
});

test("uses one total deadline across person requests", async (t) => {
  const controller = new AbortController();
  t.mock.method(AbortSignal, "timeout", (ms: number) => {
    assert.ok(ms <= 2500);
    return controller.signal;
  });
  const requests = mockTmdb(t, (url) => {
    if (url.pathname.endsWith("/search/person")) {
      controller.abort();
      return { results: [{ id: 1, name: "成龙", known_for: [movie] }] };
    }
    assert.fail("deadline should prevent another request");
  });
  const result = await searchTmdbPersonCredits("成龙", "test-key");
  assert.equal(result.requestCount, 1);
  assert.ok(requests.every((request) => request.signal === controller.signal));
});
