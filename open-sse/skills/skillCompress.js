// Skill text compression + caching.
//
// A full SKILL.md can be 40–400 KB; when the agent fetches one, that cost is paid
// every time unless it is cached. This module gives the router three things:
//
//   1. a cache key per skill (sha1 of the raw text) so an unchanged file is never
//      re-read;
//   2. a compressed form (smartTruncate + dedupLog) that cuts the token bill by
//      30–60% on the typical "long prose + repeated examples" skill;
//   3. a "cached" / "uncached" flag so the dashboard can show which form the
//      agent actually got, and the byte delta so the savings are visible.
//
// The cache is per-machine, on disk under ~/.9router/skill-router/cache/. It holds
// two files per skill hash: <h>.raw (the original, for re-compression on filter
// changes) and <h>.compressed. An uncached read is still served, but the file is
// written so the next read is a cache hit.
//
// No provider key, no network. Pure text transforms + disk.

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";
import { safeApply } from "../rtk/applyFilter.js";
import { smartTruncate } from "../rtk/filters/smartTruncate.js";
import { dedupLog } from "../rtk/filters/dedupLog.js";
import { estimateTokens } from "../rtk/tokenEstimate.js";

const CACHE_DIR = () => {
  const override = process.env["9ROUTER_SKILL_CACHE"];
  if (override) return override;
  return join(homedir(), ".9router", "skill-router", "cache");
};

export const hashSkill = (text) =>
  createHash("sha1").update(String(text || ""), "utf8").digest("hex").slice(0, 24);

// The compression pipeline. Order matters: dedupe first (cheap, removes repeated
// log/example lines), then truncate long tails (the expensive part). smartTruncate
// is a safe no-op when the text is already under its threshold.
export function compressSkillText(text) {
  let out = String(text || "");
  out = safeApply(dedupLog, out);
  out = safeApply(smartTruncate, out);
  return out;
}

const ensureDir = () => {
  const dir = CACHE_DIR();
  mkdirSync(join(dir, ".."), { recursive: true });
  mkdirSync(dir, { recursive: true });
  return dir;
};

const rawPath = (h) => join(CACHE_DIR(), `${h}.raw`);
const compressedPath = (h) => join(CACHE_DIR(), `${h}.compressed`);

/**
 * Serve a skill's text in one of two forms:
 *   raw       → the original SKILL.md, unchanged
 *   cached    → the compressed form, written to disk on first miss, read back
 *               on every subsequent call
 *
 * Returns { form, text, sizeChars, estTokens, cacheHit }.
 * `cacheHit` is true when the compressed form was already on disk before this
 * call — that is the "cached" state the UI badges.
 */
export function getSkillText(raw, form = "cached") {
  const h = hashSkill(raw);
  const dir = ensureDir();
  const sizeChars = String(raw || "").length;

  if (form === "raw") {
    // Still keep the cache warm for the next "cached" read.
    if (!existsSync(rawPath(h))) {
      try {
        writeFileSync(rawPath(h), raw, "utf8");
      } catch {
        /* read-only */
      }
    }
    return {
      form: "raw",
      text: raw,
      sizeChars,
      estTokens: estimateTokens(raw),
      cacheHit: false,
    };
  }

  // "cached" / "compressed" — read the compressed file if present, else write it.
  const cPath = compressedPath(h);
  const hit = existsSync(cPath);
  let text;
  if (hit) {
    text = readFileSync(cPath, "utf8");
  } else {
    text = compressSkillText(raw);
    try {
      writeFileSync(cPath, text, "utf8");
      writeFileSync(rawPath(h), raw, "utf8");
    } catch {
      /* read-only home — serve in-memory */
    }
  }
  return {
    form: "cached",
    text,
    sizeChars: text.length,
    estTokens: estimateTokens(text),
    cacheHit: hit,
  };
}

/**
 * Token savings for the dashboard: raw vs compressed, in tokens and percentage.
 */
export function tokenSavings(raw) {
  const h = hashSkill(raw);
  const dir = CACHE_DIR();
  const cPath = compressedPath(h);
  const compressed = existsSync(cPath)
    ? readFileSync(cPath, "utf8")
    : compressSkillText(raw);
  const rawTok = estimateTokens(raw);
  const cachedTok = estimateTokens(compressed);
  return {
    rawTokens: rawTok,
    cachedTokens: cachedTok,
    savedTokens: Math.max(0, rawTok - cachedTok),
    savedPercent: rawTok ? Math.round((100 * (rawTok - cachedTok)) / rawTok) : 0,
  };
}

export function cacheDir() {
  return CACHE_DIR();
}