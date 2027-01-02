import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");

const APK_URLS = [
  process.env.TV_APK_URL?.trim(),
  "https://github.com/dexterchock/101movies/releases/download/tv-v1.0.6/101movies-tv.apk",
  "https://101go.pages.dev/downloads/101movies-tv.apk",
  "https://github.com/dexterchock/101movies/releases/latest/download/101movies-tv.apk",
  "https://github.com/dexterchock/101movies/releases/download/tv-v1.0.5/101movies-tv.apk",
  "https://github.com/dexterchock/101movies/releases/download/tv-v1.0.4/101movies-tv.apk",
  "https://github.com/dexterchock/101movies/releases/download/tv-v1.0.3/101movies-tv.apk",
  "https://github.com/dexterchock/101movies/releases/download/tv-v1.0.2/101movies-tv.apk",
  "https://github.com/dexterchock/101movies/releases/download/tv-v1.0.1/101movies-tv.apk",
].filter((url, idx, arr) => Boolean(url) && arr.indexOf(url) === idx);
const DIST_APK = path.join(repoRoot, "dist", "downloads", "101movies-tv.apk");
const VERSION_MANIFEST = path.join(repoRoot, "public", "downloads", "tv-version.json");
const LOCAL_FALLBACK_APKS = [
  path.join(repoRoot, "android-tv", "build", "101movies-tv-release.apk"),
  path.join(repoRoot, "android-tv", "build", "101movies-tv.apk"),
];

function readExpectedSha256() {
  try {
    if (!fs.existsSync(VERSION_MANIFEST)) return null;
    const raw = JSON.parse(fs.readFileSync(VERSION_MANIFEST, "utf8"));
    const sha = typeof raw?.sha256 === "string" ? raw.sha256.trim().toLowerCase() : "";
    return /^[0-9a-f]{64}$/.test(sha) ? sha : null;
  } catch {
    return null;
  }
}

function sha256Hex(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex").toLowerCase();
}

function isValidApkBuffer(buf) {
  return (
    buf.length >= 10_000 &&
    buf.length <= 5_000_000 &&
    buf[0] === 0x50 &&
    buf[1] === 0x4b &&
    buf[2] === 0x03 &&
    buf[3] === 0x04
  );
}

async function main() {
  fs.mkdirSync(path.dirname(DIST_APK), { recursive: true });
  const expectedSha256 = readExpectedSha256();

  for (const url of APK_URLS) {
    try {
      const res = await fetch(url, {
        redirect: "follow",
        signal: AbortSignal.timeout(15_000),
        headers: { "User-Agent": "101movies-build/1.0" },
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const buf = Buffer.from(await res.arrayBuffer());
      if (!isValidApkBuffer(buf)) {
        throw new Error(`Invalid APK payload (${buf.length} bytes)`);
      }
      if (expectedSha256) {
        const actualSha = sha256Hex(buf);
        if (actualSha !== expectedSha256) {
          throw new Error(`SHA-256 mismatch (got ${actualSha}, expected ${expectedSha256})`);
        }
      }
      fs.writeFileSync(DIST_APK, buf);
      console.log(
        `[fetch-tv-apk] Downloaded ${url} -> dist/downloads/101movies-tv.apk (${buf.length} bytes)`
      );
      return;
    } catch (err) {
      console.warn(
        `[fetch-tv-apk] Failed to fetch ${url}: ${err?.message || err}`
      );
    }
  }

  for (const fallbackPath of LOCAL_FALLBACK_APKS) {
    if (fs.existsSync(fallbackPath)) {
      const fallbackBuf = fs.readFileSync(fallbackPath);
      if (!isValidApkBuffer(fallbackBuf)) continue;
      if (expectedSha256) {
        const actualSha = sha256Hex(fallbackBuf);
        if (actualSha !== expectedSha256) {
          console.warn(
            `[fetch-tv-apk] Skipping local fallback ${fallbackPath}: SHA-256 mismatch (got ${actualSha}, expected ${expectedSha256})`
          );
          continue;
        }
      }
      fs.writeFileSync(DIST_APK, fallbackBuf);
      console.log(
        `[fetch-tv-apk] Copied local fallback -> dist/downloads/101movies-tv.apk (${fallbackBuf.length} bytes)`
      );
      return;
    }
  }

  if (process.env.CF_PAGES === "1") {
    throw new Error(
      "[fetch-tv-apk] Failed to fetch release APK on Cloudflare Pages build; aborting to prevent SPA HTML fallback"
    );
  }

  console.warn(
    "[fetch-tv-apk] Warning: no release APK written to dist/downloads/101movies-tv.apk"
  );
}

await main();
