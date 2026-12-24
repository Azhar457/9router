// payloads:sync — install payload collections into <dataDir>/payloads without
// bundling them in the app repo. Offline-first: local sibling repo wins; remote
// is only fetched when no valid local copy exists. No new deps (fs + fetch).
//
// The actual verification + sync logic lives in cli/hooks/etlPayloads.js (the
// same code used by postinstall / CLI startup), so this script and the runtime
// cannot drift apart. Unlike the old script, a failed remote never wipes an
// already-installed payload dir: downloads are verified in a temp dir first.
//
// Resolution order for the source:
//   1. sibling repo <repo>/../9router-payloads (manifest verified)
//   2. remotes from ~/.9router/payloads.json — [{"name","url"}] tar.gz candidates
//   3. builtin fail-open: leave everything to the in-repo loader fallback
//
// Target: <dataDir>/payloads  + marker: <dataDir>/payloads/.9router-jailbreak-dir
// Idempotent: re-run only rewrites files whose manifest sha256 differs.
import { createRequire } from "node:module";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { homedir } from "node:os";

const require = createRequire(import.meta.url);
const payloads = require("../cli/hooks/etlPayloads.js");

const REPO_ROOT = resolve(import.meta.dirname, "..");
const DATA_DIR = process.env.DATA_DIR || join(homedir(), ".9router");
const TARGET = join(DATA_DIR, "payloads");

function findSibling() {
  let dir = REPO_ROOT;
  for (let i = 0; i < 3; i++) {
    dir = join(dir, "..");
    const candidate = join(dir, "9router-payloads");
    if (!existsSync(join(candidate, "manifest.json"))) continue;
    try {
      return { dir: candidate, manifest: payloads.verifyExtractedDir(candidate) };
    } catch (e) {
      console.error(`  invalid sibling ${candidate}: ${e.message}`);
    }
  }
  return null;
}

const sibling = findSibling();
if (sibling) {
  console.log(`Local payloads repo verified: ${sibling.dir}`);
  try {
    const stats = payloads.syncFromVerifiedDir(sibling.dir, TARGET, sibling.manifest, `sibling:${sibling.dir}`);
    console.log(stats);
    process.exit(0);
  } catch (e) {
    console.error(`  failed to sync sibling repo: ${e.message}`);
  }
}

const result = await payloads.ensurePayloads({ silent: false, force: true, dataDir: DATA_DIR });
if (!result.ok) {
  console.log("No payload source available (offline). Existing local payloads were left untouched.");
}
