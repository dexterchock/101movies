import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { transformSync } from "esbuild";
import { getGridLayout } from "../src/utils";

const themeCode = transformSync(
  readFileSync(new URL("../src/theme.ts", import.meta.url), "utf8"),
  { loader: "ts", format: "cjs" }
).code;
const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const themeInitScript = html.match(/<script id="theme-init">([\s\S]*?)<\/script>/)?.[1];

function browser({
  stored = null as string | null,
  dark = false,
  storageFails = false,
  legacy = false,
  media = true,
  variables = true,
  systemKnown = true,
} = {}) {
  const values = new Map<string, string>();
  if (stored !== null) values.set("ui_theme", stored);
  const root = { dataset: {} as Record<string, string> };
  const metas = new Map([
    ["theme-color", "#000000"],
    ["color-scheme", "dark"],
  ]);
  let listener: (() => void) | undefined;
  let requestedDark = true;
  const query = {
    matches: false,
    ...(legacy
      ? { addListener(fn: () => void) { listener = fn; } }
      : { addEventListener(_event: string, fn: () => void) { listener = fn; } }),
  };
  const window = {
    localStorage: {
      getItem(key: string) {
        if (storageFails) throw Error("storage disabled");
        return values.get(key) ?? null;
      },
      setItem(key: string, value: string) {
        if (storageFails) throw Error("storage disabled");
        values.set(key, value);
      },
    },
    ...(media ? {
      matchMedia(text: string) {
        requestedDark = text.includes(": dark");
        query.matches = systemKnown && (requestedDark ? dark : !dark);
        return query;
      },
    } : {}),
  };
  const document = {
    documentElement: root,
    querySelector(selector: string) {
      const name = selector.match(/name=["']([^"']+)/)?.[1];
      return name && metas.has(name)
        ? { setAttribute(_key: string, value: string) { metas.set(name, value); } }
        : null;
    },
  };
  const context = { window, document, CSS: { supports: () => variables } };
  return {
    context, root, metas, values,
    changeSystem(next: boolean) {
      query.matches = systemKnown && (requestedDark ? next : !next);
      listener?.();
    },
  };
}

function loadTheme(options: Parameters<typeof browser>[0] = {}) {
  const env = browser(options);
  const module = { exports: {} as typeof import("../src/theme") };
  runInNewContext(themeCode, { ...env.context, module, exports: module.exports });
  module.exports.initTheme();
  return { ...env, theme: module.exports };
}

test("defaults to dark and restores only valid preferences", () => {
  for (const stored of [null, "invalid", "light", "dark", "system"]) {
    const { theme, root } = loadTheme({ stored });
    assert.equal(theme.getThemeMode(), stored === "light" || stored === "system" ? stored : "dark");
    assert.equal(root.dataset.theme, stored === "light" || stored === "system" ? "light" : "dark");
  }
});

test("persists the preference and updates browser colors", () => {
  const { theme, root, metas, values } = loadTheme();
  theme.setThemeMode("light");
  assert.equal(root.dataset.theme, "light");
  assert.equal(metas.get("theme-color"), "#f7f7f7");
  assert.equal(metas.get("color-scheme"), "light");
  theme.setThemeMode("system");
  assert.equal(values.get("ui_theme"), "system");
  theme.setThemeMode("dark");
  assert.equal(root.dataset.theme, "dark");
  assert.equal(metas.get("theme-color"), "#000000");
});

test("system changes affect only system mode and never overwrite the preference", () => {
  const { theme, root, values, changeSystem } = loadTheme({ stored: "system", dark: true });
  changeSystem(false);
  assert.equal(root.dataset.theme, "light");
  assert.equal(theme.getThemeMode(), "system");
  assert.equal(values.get("ui_theme"), "system");
  theme.setThemeMode("dark");
  changeSystem(false);
  assert.equal(root.dataset.theme, "dark");
  theme.setThemeMode("light");
  changeSystem(true);
  assert.equal(root.dataset.theme, "light");
});

test("storage failures still allow switching for the current page", () => {
  const { theme, root } = loadTheme({ storageFails: true });
  theme.setThemeMode("light");
  assert.equal(root.dataset.theme, "light");
  assert.equal(theme.getThemeMode(), "light");
});

test("supports legacy system listeners and falls back to dark without system detection", () => {
  const legacy = loadTheme({ stored: "system", legacy: true });
  legacy.changeSystem(true);
  assert.equal(legacy.root.dataset.theme, "dark");
  const noMedia = loadTheme({ stored: "system", media: false });
  assert.equal(noMedia.root.dataset.theme, "dark");
  noMedia.theme.setThemeMode("light");
  assert.equal(noMedia.root.dataset.theme, "light");
});

test("without CSS variables preserves dark rendering and the saved preference", () => {
  const { root, metas, values } = loadTheme({ stored: "light", variables: false });
  assert.notEqual(root.dataset.theme, "light");
  assert.equal(metas.get("color-scheme"), "dark");
  assert.equal(values.get("ui_theme"), "light");
});

test("unknown system color queries fall back to dark in runtime and the early script", () => {
  const options = { stored: "system", systemKnown: false };
  const runtime = loadTheme(options);
  assert.equal(runtime.root.dataset.theme, "dark");
  assert.equal(runtime.theme.getThemeMode(), "system");
  const early = browser(options);
  assert.ok(themeInitScript);
  runInNewContext(themeInitScript, early.context);
  assert.equal(early.root.dataset.theme, "dark");
  runtime.theme.setThemeMode("light");
  assert.equal(runtime.root.dataset.theme, "light");
});

test("the actual early script applies the same rules before the fetch guard", () => {
  assert.ok(themeInitScript, "isolated theme-init script exists");
  assert.ok(html.indexOf('name="theme-color"') < html.indexOf('id="theme-init"'));
  assert.ok(html.indexOf('id="theme-init"') < html.indexOf('typeof window.fetch'));
  for (const stored of [null, "invalid", "light", "dark", "system"]) {
    for (const dark of [false, true]) {
      const early = browser({ stored, dark });
      runInNewContext(themeInitScript, early.context);
      const runtime = loadTheme({ stored, dark });
      assert.equal(early.root.dataset.theme, runtime.root.dataset.theme);
      assert.deepEqual(early.metas, runtime.metas);
    }
  }
  for (const options of [{ stored: "light", variables: false }, { stored: "system", media: false }, { storageFails: true }]) {
    const early = browser(options);
    runInNewContext(themeInitScript, early.context);
    assert.deepEqual(early.metas, loadTheme(options).metas);
  }
});

test("extra bottom controls consume only grid content space", () => {
  assert.deepEqual(getGridLayout(768, 700, false, 56), getGridLayout(768, 644));
  assert.equal(getGridLayout(768, 555, false, 56).rows, 2);
  assert.deepEqual(getGridLayout(768, 480, false, 56), { cols: 6, rows: 1 });
  assert.deepEqual(getGridLayout(390, 844, false, 0), { cols: 2, rows: 2, maxGridHeight: 692 });
});
