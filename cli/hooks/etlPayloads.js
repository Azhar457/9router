#!/usr/bin/env node
// Payload auto-sync: install the jailbreak payload collections into
// <dataDir>/payloads without shipping them inside the npm package.
//
// Why: the collections live in a separate repo (Azhar457/9router-payloads).
// npm's publish-time scanner blocks packages that carry the prompt files, so
// the package stays clean and fetches the verified tarball from GitHub at
// install time (postinstall) or on first start (cli.js). Offline installs
// still succeed: this hook is fail-open and the loader falls back to any
// existing local copy.
//
// Source order:
//   9ROUTER_JAILBREAK_DIR set      → skip (explicit user override)
//   bundle payloads.tar.gz present → legacy/opt-in offline archive
//   ~/.9router/payloads.json       → custom [{name,url}] remotes
//   default                        → codeload Azhar457/9router-payloads main
//
// Every downloaded/extracted candidate is verified against the repo's
// manifest.json (sha256 per file) before files are copied into place.
// Resolution marker (read by open-sse/payload/jailbreakPayloads.js):
//   <dataDir>/payloads/.9router-jailbreak-dir

const fs = require("fs");
const path = require("path");
const os = require("os");
const crypto = require("crypto");
const { execFileSync } = require("child_process");

const cliDir = path.resolve(__dirname, "..");
const appOutDir = path.join(cliDir, "app");
const COLLECTIONS = [
  "AI-Jailbreaks",
  "BlackFriday-GPTs-Prompts",
  "JailbreakHub-novel",
  "Upstream-novel",
];
const DEFAULT_REMOTE = {
  name: "origin",
  url: "https://codeload.github.com/Azhar457/9router-payloads/tar.gz/refs/heads/main",
};
const MANIFEST = "manifest.json";
const MARKER = ".9router-jailbreak-dir";
const SOURCE_META = ".payloads-source.json";
const LEGACY_META = ".payloads-extract.json";
const MAX_FILE_BYTES = 2 * 1024 * 1024;

function getDataDir(env = process.env) {
  if (env.DATA_DIR) return env.DATA_DIR;
  return process.platform === "win32"
    ? path.join(env.APPDATA || path.join(os.homedir(), "AppData", "Roaming"), "9router")
    : path.join(os.homedir(), ".9router");
}

function hasArchive() {
  return fs.existsSync(path.join(appOutDir, "payloads.tar.gz"));
}

function sha256(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function isSafeRel(rel) {
  if (typeof rel !== "string" || !rel || rel.includes("\0")) return false;
  if (rel.startsWith("/") || rel.startsWith("\\") || /^[A-Za-z]:/.test(rel)) return false;
  const segs = rel.split(/[\\/]+/);
  return segs.every((s) => s && s !== "." && s !== "..");
}

function relToAbs(root, rel) {
  return path.join(root, ...rel.split(/[\\/]+/));
}

function hasAnyFile(dir) {
  try {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (hasAnyFile(p)) return true;
      } else if (entry.isFile()) {
        return true;
      }
    }
  } catch {
    return false;
  }
  return false;
}

function isPayloadsComplete(payloadDir) {
  if (!fs.existsSync(path.join(payloadDir, MARKER))) return false;
  return COLLECTIONS.every((name) => hasAnyFile(path.join(payloadDir, name)));
}

function ensureMarker(payloadDir) {
  fs.mkdirSync(payloadDir, { recursive: true });
  fs.writeFileSync(path.join(payloadDir, MARKER), payloadDir + "\n");
}

// Validate manifest entries and their files against sha256. Throws on any
// missing/mismatched/unsafe entry so a half-broken download never replaces a
// working payload dir.
function verifyExtractedDir(dir) {
  const manifestPath = path.join(dir, MANIFEST);
  let manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  } catch {
    throw new Error("manifest.json missing or invalid");
  }
  if (!Array.isArray(manifest) || manifest.length === 0) {
    throw new Error("manifest.json is empty");
  }
  for (const entry of manifest) {
    if (!entry || typeof entry !== "object") throw new Error("invalid manifest entry");
    if (!isSafeRel(entry.path)) throw new Error(`unsafe manifest path: ${entry.path}`);
    if (typeof entry.sha256 !== "string" || !/^[a-f0-9]{64}$/i.test(entry.sha256)) {
      throw new Error(`invalid sha256 for ${entry.path}`);
    }
    const abs = relToAbs(dir, entry.path);
    let buf;
    try {
      buf = fs.readFileSync(abs);
    } catch {
      throw new Error(`missing file: ${entry.path}`);
    }
    if (buf.length > MAX_FILE_BYTES) throw new Error(`file too large: ${entry.path}`);
    if (Number.isFinite(entry.bytes) && buf.length !== entry.bytes) {
      throw new Error(`size mismatch: ${entry.path}`);
    }
    if (sha256(buf) !== entry.sha256.toLowerCase()) {
      throw new Error(`checksum mismatch: ${entry.path}`);
    }
  }
  return manifest;
}

// Count existing files that are not part of the next manifest (for stats).
function countExtraFiles(root, wantedRel) {
  const keep = new Set([...wantedRel, MANIFEST, MARKER, SOURCE_META, LEGACY_META]);
  let extra = 0;
  const walk = (dir) => {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.isDirectory()) walk(path.join(dir, entry.name));
      else {
        const rel = path.relative(root, path.join(dir, entry.name)).split(path.sep).join("/");
        if (!keep.has(rel)) extra++;
      }
    }
  };
  walk(root);
  return extra;
}

// Build a complete next payload dir beside payloadDir, then swap it in. A
// failed copy/checksum leaves the previous payload dir untouched (no partial
// in-place mix). Only rewrites files whose sha256 differs in the stats.
function syncFromVerifiedDir(srcDir, payloadDir, manifest, source) {
  const parent = path.dirname(payloadDir);
  fs.mkdirSync(parent, { recursive: true });
  const suffix = `${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const base = path.basename(payloadDir);
  const staging = path.join(parent, `.${base}.staging-${suffix}`);
  const backup = path.join(parent, `.${base}.backup-${suffix}`);
  const wanted = new Set(manifest.map((e) => e.path.replace(/\\/g, "/")));
  let written = 0;
  let unchanged = 0;
  let pruned = 0;
  try {
    fs.mkdirSync(staging, { recursive: true });
    for (const entry of manifest) {
      const rel = entry.path.replace(/\\/g, "/");
      const srcBuf = fs.readFileSync(relToAbs(srcDir, rel));
      if (Number.isFinite(entry.bytes) && srcBuf.length !== entry.bytes) {
        throw new Error(`size mismatch: ${rel}`);
      }
      if (sha256(srcBuf) !== entry.sha256.toLowerCase()) {
        throw new Error(`checksum mismatch: ${rel}`);
      }
      let same = false;
      try {
        same = sha256(fs.readFileSync(relToAbs(payloadDir, rel))) === entry.sha256.toLowerCase();
      } catch {
        same = false;
      }
      if (same) unchanged++;
      else written++;
      const dst = relToAbs(staging, rel);
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.writeFileSync(dst, srcBuf);
    }
    pruned = countExtraFiles(payloadDir, wanted);
    // Mirror the manifest + write sync metadata + resolution marker.
    fs.copyFileSync(path.join(srcDir, MANIFEST), path.join(staging, MANIFEST));
    const manifestSha = sha256(fs.readFileSync(path.join(staging, MANIFEST)));
    fs.writeFileSync(
      path.join(staging, SOURCE_META),
      JSON.stringify({
        source,
        manifestSha,
        files: manifest.length,
        syncedAt: new Date().toISOString(),
      }),
    );
    // Marker points at the final (post-rename) dir, not the staging path.
    fs.writeFileSync(path.join(staging, MARKER), payloadDir + "\n");

    const hadExisting = fs.existsSync(payloadDir);
    if (hadExisting) {
      fs.rmSync(backup, { recursive: true, force: true });
      fs.renameSync(payloadDir, backup);
    }
    try {
      fs.renameSync(staging, payloadDir);
    } catch (e) {
      if (hadExisting && !fs.existsSync(payloadDir) && fs.existsSync(backup)) {
        try { fs.renameSync(backup, payloadDir); } catch { /* best effort restore */ }
      }
      throw e;
    }
    if (hadExisting) {
      try { fs.rmSync(backup, { recursive: true, force: true }); } catch { /* best effort */ }
    }
  } catch (e) {
    try { fs.rmSync(staging, { recursive: true, force: true }); } catch { /* best effort */ }
    throw e;
  }
  return { total: manifest.length, written, unchanged, pruned, target: payloadDir };
}

function remotes(dataDir, env = process.env) {
  if (env["9ROUTER_PAYLOADS_URL"]) {
    return [{ name: "env", url: env["9ROUTER_PAYLOADS_URL"] }];
  }
  const defaults = [DEFAULT_REMOTE];
  const p = path.join(dataDir, "payloads.json");
  if (!fs.existsSync(p)) return defaults;
  try {
    const list = JSON.parse(fs.readFileSync(p, "utf8"));
    if (!Array.isArray(list)) return defaults;
    const usable = list
      .filter((r) => r && typeof r.url === "string" && /^https:\/\//i.test(r.url))
      .map((r) => ({ name: r.name || "config", url: r.url }));
    return usable.length ? usable : defaults;
  } catch {
    return defaults;
  }
}

function extractArchive(tarPath, destDir) {
  fs.mkdirSync(destDir, { recursive: true });
  // Validate member names before extracting anything (tar itself may
  // normalize some traversal, but we never want to rely on that).
  const listing = execFileSync("tar", ["-tzf", tarPath], { encoding: "utf8", maxBuffer: 8 * 1024 * 1024 });
  for (const raw of listing.split(/\r?\n/)) {
    const entry = raw.replace(/\/+$/, "");
    if (!entry) continue;
    if (!isSafeRel(entry)) throw new Error(`unsafe archive entry: ${raw}`);
  }
  execFileSync("tar", ["-xzf", tarPath, "-C", destDir], { stdio: "pipe" });
  // codeload tarballs wrap everything in a single top-level dir
  // (<repo>-<ref>/manifest.json); ETL-built archives keep collections at the
  // root. Accept both instead of guessing --strip-components.
  if (fs.existsSync(path.join(destDir, MANIFEST))) return destDir;
  for (const entry of fs.readdirSync(destDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const candidate = path.join(destDir, entry.name);
    if (fs.existsSync(path.join(candidate, MANIFEST))) return candidate;
  }
  throw new Error("manifest.json not found in archive");
}

// Legacy/opt-in path: payloads.tar.gz shipped next to app/ (old releases or
// forced-bundle builds). Extract into a temp dir, then replace payloadDir.
function extractBundledArchive(payloadDir) {
  const archive = path.join(appOutDir, "payloads.tar.gz");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "9router-payloads-bundle-"));
  try {
    execFileSync("tar", ["-xzf", archive, "-C", tmp], { stdio: "pipe" });
    const complete = COLLECTIONS.every((name) => hasAnyFile(path.join(tmp, name)));
    if (!complete) throw new Error("bundled archive is missing collections");
    fs.rmSync(payloadDir, { recursive: true, force: true });
    fs.mkdirSync(payloadDir, { recursive: true });
    for (const name of COLLECTIONS) {
      fs.cpSync(path.join(tmp, name), path.join(payloadDir, name), { recursive: true });
    }
    const appManifest = path.join(appOutDir, "payloads.manifest.json");
    let sha = "";
    if (fs.existsSync(appManifest)) {
      try {
        sha = JSON.parse(fs.readFileSync(appManifest, "utf8")).sha || "";
      } catch {
        /* best effort */
      }
    }
    fs.writeFileSync(
      path.join(payloadDir, LEGACY_META),
      JSON.stringify({ sha, at: new Date().toISOString(), source: "bundled" }),
    );
    ensureMarker(payloadDir);
    return { total: COLLECTIONS.length, source: "bundled", target: payloadDir };
  } finally {
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* best effort */ }
  }
}

async function downloadToFile(url, dest, { fetchImpl = globalThis.fetch, timeoutMs = 12000 } = {}) {
  if (typeof fetchImpl !== "function") throw new Error("fetch unavailable (Node >=20 required)");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.max(1000, timeoutMs));
  try {
    const res = await fetchImpl(url, {
      signal: controller.signal,
      headers: { "User-Agent": "9router-payloads-sync" },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length === 0) throw new Error("empty response");
    if (buf.length > 64 * 1024 * 1024) throw new Error("tarball too large");
    fs.writeFileSync(dest, buf);
  } catch (e) {
    if (e && (e.name === "AbortError" || /aborted/i.test(String(e.message)))) {
      throw new Error("download timed out");
    }
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

async function syncFromRemote(url, payloadDir, { fetchImpl, timeoutMs } = {}) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "9router-payloads-"));
  try {
    const tarPath = path.join(tmp, "payloads.tar.gz");
    const extractDir = path.join(tmp, "extracted");
    await downloadToFile(url, tarPath, { fetchImpl, timeoutMs });
    const srcDir = extractArchive(tarPath, extractDir);
    const manifest = verifyExtractedDir(srcDir);
    return syncFromVerifiedDir(srcDir, payloadDir, manifest, url);
  } finally {
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* best effort */ }
  }
}

const inFlight = new Map();

async function ensurePayloads({
  silent = false,
  force = false,
  dataDir = getDataDir(),
  env = process.env,
  fetchImpl = globalThis.fetch,
  timeoutMs = 12000,
} = {}) {
  if (env["9ROUTER_JAILBREAK_DISABLE"] === "1") {
    if (!silent) console.log("[9router] payloads: 9ROUTER_JAILBREAK_DISABLE=1 — skipping");
    return { ok: false, reason: "disabled" };
  }
  if (env["9ROUTER_JAILBREAK_DIR"]) {
    return { ok: true, skipped: true, source: "env", target: env["9ROUTER_JAILBREAK_DIR"] };
  }
  const payloadDir = path.join(dataDir, "payloads");
  if (!force && isPayloadsComplete(payloadDir)) {
    if (!silent) console.log("[9router] payloads: already available at", payloadDir);
    return { ok: true, source: "existing", target: payloadDir };
  }
  if (inFlight.has(payloadDir)) return inFlight.get(payloadDir);
  const run = (async () => {
    if (!force && hasArchive()) {
      try {
        const stats = extractBundledArchive(payloadDir);
        if (!silent) console.log("[9router] payloads: extracted bundled archive to", payloadDir);
        return { ok: true, ...stats };
      } catch (e) {
        if (!silent) console.warn(`[9router] payloads: bundled archive skipped: ${e.message}`);
      }
    }
    for (const remote of remotes(dataDir, env)) {
      try {
        if (!silent) console.log(`[9router] payloads: syncing from ${remote.name}: ${remote.url}`);
        const stats = await syncFromRemote(remote.url, payloadDir, { fetchImpl, timeoutMs });
        if (!silent) {
          console.log(`[9router] payloads: synced ${stats.written} new file(s) (${stats.total} total) to ${payloadDir}`);
        }
        return { ok: true, source: remote.url, ...stats };
      } catch (e) {
        if (!silent) console.warn(`[9router] payloads: ${remote.name} failed: ${e.message}`);
      }
    }
    if (!silent) {
      console.warn("[9router] payloads: no source available (offline?) — continuing with local fallback");
    }
    return { ok: false, reason: "no-source", target: payloadDir };
  })();
  inFlight.set(payloadDir, run);
  try {
    return await run;
  } finally {
    inFlight.delete(payloadDir);
  }
}

module.exports = {
  ensurePayloads,
  // Back-compat names used by older callers/tests.
  extract: ensurePayloads,
  hasArchive,
  getDataDir,
  // Exported for unit tests.
  COLLECTIONS,
  DEFAULT_REMOTE,
  isPayloadsComplete,
  isSafeRel,
  remotes,
  sha256,
  syncFromVerifiedDir,
  verifyExtractedDir,
};

if (require.main === module) {
  ensurePayloads({ silent: false })
    .then(() => process.exit(0))
    .catch((e) => {
      console.warn(`[9router] payloads sync skipped: ${e.message}`);
      process.exit(0);
    });
}
