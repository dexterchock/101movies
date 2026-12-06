import assert from "node:assert/strict";
import { test } from "node:test";
import { api, searchCache } from "../src/api.js";

function storage(): Storage {
  const values = new Map<string, string>();
  return {
    get length() { return values.size; },
    clear: () => values.clear(),
    getItem: (key) => values.get(key) ?? null,
    key: (index) => Array.from(values.keys())[index] ?? null,
    removeItem: (key) => { values.delete(key); },
    setItem: (key, value) => { values.set(key, value); },
  };
}

test("bypasses old title-only search cache and caches combined results for name variants", async (t) => {
  const sessionStorage = storage();
  const oldKey = `api_search_v7:/api/tmdb/search?q=${encodeURIComponent("成龙")}&v=9`;
  const oldResults = [{ id: 1, media_type: "tv", name: "成龙历险记" }];
  const results = [...oldResults, { id: 2, media_type: "movie", title: "警察故事" }];
  sessionStorage.setItem(oldKey, JSON.stringify({ e: Date.now() + 900000, d: oldResults }));
  (globalThis as any).window = {
    location: { hostname: "movies.test" }, localStorage: storage(), sessionStorage,
  };
  t.after(() => {
    delete (globalThis as any).window;
    searchCache.clear();
  });
  const requests: string[] = [];
  t.mock.method(globalThis, "fetch", async (path: string) => {
    requests.push(path);
    return Response.json({ results });
  });

  assert.deepEqual(await api.search(" 成龍 "), results);
  assert.deepEqual(await api.search("成龙"), results);
  assert.equal(requests.length, 1);
  assert.notEqual(new URL(requests[0], "https://movies.test").searchParams.get("v"), "9");
  searchCache.clear();
  assert.deepEqual(api.getCachedSearch("成龍"), results);
  assert.deepEqual(JSON.parse(sessionStorage.getItem(oldKey)!).d, oldResults);
});

test("canceled searches do not populate the search cache", async (t) => {
  t.mock.method(globalThis, "fetch", async (_path: string, init?: RequestInit) => {
    init?.signal?.throwIfAborted();
    throw new DOMException("Aborted", "AbortError");
  });
  const controller = new AbortController();
  const pending = api.search("周星驰", controller.signal);
  controller.abort();
  await assert.rejects(pending, { name: "AbortError" });
  assert.equal(api.getCachedSearch("周星驰"), undefined);
});
