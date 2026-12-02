// Skill Router registry — loads SKILL.md files from the local skill roots and
// registers them as router entries, the same way strixPayloads.js ingests
// strix-payloads/.
//
// Why: the router needs one index of every skill an agent can pull, with the
// front-matter description and real size, so the dashboard can render rows and
// an agent can fetch just the skill it needs (pointer mode).
//
// Roots, in order:
//   1. 9ROUTER_SKILL_DIR (repeatable, colon-separated) — explicit override
//   2. ~/.agents/skills, ~/.claude/skills, ~/.config/opencode/skills,
//      ~/.claude/plugins/marketplaces/egm/skills, ~/.hermes/skills
//   3. <repo>/skills (in-repo, shipped with the tarball)
//
// 9ROUTER_SKILL_DISABLE=1 → register nothing. Sync read at module load, cached
// in memory — fail-open, same contract as strixPayloads.js.

import { readFileSync, readdirSync, existsSync, statSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";

function resolveThisDir() {
  try {
    if (typeof import.meta !== "undefined" && import.meta.url) {
      const p = fileURLToPath(import.meta.url);
      if (p && (p.startsWith("/") || /^[A-Za-z]:[\\/]/.test(p))) return p;
    }
  } catch {
    // cross-OS URL on a different host
  }
  try {
    if (typeof __dirname === "string") return __dirname;
  } catch {
    // ignore
  }
  return process.cwd();
}
const THIS_DIR = resolveThisDir();
const REPO_ROOT = join(THIS_DIR, "..", "..");

function skillRoots() {
  if (process.env["9ROUTER_SKILL_DISABLE"] === "1") return [];
  const roots = [];
  const override = process.env["9ROUTER_SKILL_DIR"];
  if (override) {
    for (const p of override.split(":")) if (p.trim()) roots.push(p.trim());
    return roots;
  }
  const home = homedir();
  roots.push(
    join(home, ".agents", "skills"),
    join(home, ".claude", "skills"),
    join(home, ".config", "opencode", "skills"),
    join(home, ".claude", "plugins", "marketplaces", "egm", "skills"),
    join(home, ".hermes", "skills"),
  );
  roots.push(join(REPO_ROOT, "skills"));
  return roots.filter((d) => existsSync(d));
}

// Minimal YAML front-matter reader — enough for `name:` and `description:`
// (single-line or folded block). Not a general YAML parser.
function parseFrontMatter(raw) {
  if (!raw.startsWith("---")) return {};
  const end = raw.indexOf("\n---", 3);
  if (end === -1) return {};
  const block = raw.slice(3, end);
  const out = {};
  let key = null;
  for (const line of block.split("\n")) {
    const m = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(line);
    if (m) {
      key = m[1];
      out[key] = m[2].trim();
    } else if (key && /^\s+/.test(line)) {
      // folded / indented continuation
      out[key] = `${out[key]} ${line.trim()}`.trim();
    }
  }
  return out;
}

function walkSkills(dir, acc, cat, depth = 0) {
  if (depth > 4) return;
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries) {
    if (!e.isDirectory()) continue;
    if (e.name.startsWith(".") || e.name === "node_modules") continue;
    const full = join(dir, e.name);
    const skillFile = join(full, "SKILL.md");
    if (existsSync(skillFile)) {
      try {
        const raw = readFileSync(skillFile, "utf8");
        const fm = parseFrontMatter(raw);
        const name = (fm.name || e.name).trim();
        const description = (fm.description || "").trim();
        acc.push({
          id: `${e.name}`,
          name,
          description,
          cat,
          sizeChars: raw.length,
          estTokens: Math.round(raw.length / 4),
          path: full,
          text: raw,
        });
      } catch {
        // unreadable skill — skip, fail-open
      }
      continue;
    }
    walkSkills(full, acc, cat, depth + 1);
  }
}

let cache = null;

function build() {
  const acc = [];
  const home = homedir();
  const roots = skillRoots();
  for (const root of roots) {
    // Category = the root's own folder name, so the dashboard can group by
    // where the skill came from (hermes, claude, opencode, egm, agents, repo).
    let cat = "repo";
    if (root === join(home, ".agents", "skills")) cat = "agents";
    else if (root === join(home, ".claude", "skills")) cat = "claude";
    else if (root === join(home, ".config", "opencode", "skills")) cat = "opencode";
    else if (root.includes("egm")) cat = "egm";
    else if (root === join(home, ".hermes", "skills")) cat = "hermes";
    walkSkills(root, acc, cat);
  }
  // Dedupe by id — first root wins (matches the precedence above).
  const seen = new Set();
  const rows = [];
  for (const r of acc) {
    if (seen.has(r.id)) continue;
    seen.add(r.id);
    rows.push(r);
  }
  return rows;
}

export function getSkillRouterEntries() {
  if (!cache) cache = build();
  return cache;
}

export function getSkillRouterEntry(id) {
  return getSkillRouterEntries().find((r) => r.id === id) || null;
}