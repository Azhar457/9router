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
import { lstatSync, realpathSync } from "node:fs";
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

// Every upstream skill repo the router treats as "featured": each becomes a card that
// links to its official source and can be imported, and every skill that came from one
// is flagged so the UI can group and recommend them. Matching is by path segment, never
// an absolute path — that is what keeps a fresh checkout working on Windows/macOS/Linux.
export const FEATURED_REPOS = [
  {
    id: "impeccable",
    name: "Impeccable",
    repo: "pbakaus/impeccable",
    url: "https://github.com/pbakaus/impeccable",
    match: ["impeccable"],
    blurb: "Use LAST, to polish: tidy interfaces, spacing/type/color/copy/motion — no generic AI-slop patterns (Paul Bakaus).",
  },
  {
    id: "hallmark",
    name: "Hallmark",
    repo: "Nutlope/hallmark",
    url: "https://github.com/Nutlope/hallmark",
    match: ["hallmark"],
    blurb: "Use AFTER a draft exists, to audit: brand/theme coherence, material themes, browser linting, visual checks (Nutlope).",
  },
  {
    id: "modern-web-guidance",
    name: "Modern Web Guidance",
    repo: "GoogleChrome/modern-web-guidance",
    url: "https://github.com/GoogleChrome/modern-web-guidance",
    match: ["modern-web-guidance"],
    blurb: "Google Chrome team — modern browser APIs, accessibility standards, current web perf practice.",
  },
  {
    id: "superpowers",
    name: "Superpowers",
    repo: "obra/superpowers",
    url: "https://github.com/obra/superpowers",
    match: ["superpowers"],
    blurb: "Core software-development skills — brainstorming, planning, TDD, debugging.",
  },
  {
    id: "mattpocock-skills",
    name: "Matt Pocock Skills",
    repo: "mattpocock/skills",
    url: "https://github.com/mattpocock/skills",
    match: ["/skills/skills/", "mattpocock"],
    blurb: "Matt Pocock — engineering workflow skills (tdd, triage, to-spec, prototype, research…), writing and productivity.",
  },
  {
    id: "egm",
    name: "EGM (Elephant-Goldfish)",
    repo: "google/elephant-goldfish-model",
    url: "https://github.com/google/elephant-goldfish-model",
    match: ["elephant-goldfish-model", "marketplaces/egm", "/egm/"],
    blurb: "Google plugin — the elephant drafts the design spec, the goldfish reviews it with fresh eyes.",
  },
  // Design / anti-AI-slop skills. These are the ones the dashboard recommends
  // installing together: frontend-design builds, taste-skill gates, hallmark
  // audits, unslop cleans, ui-ux-pro-max generates the design system.
  {
    id: "frontend-design",
    name: "Frontend Design",
    repo: "anthropics/skills",
    url: "https://github.com/anthropics/skills",
    match: ["skills/frontend-design", "/frontend-design/"],
    blurb: "Use FIRST, to build new UI: distinctive visual design, deliberate type, no templated defaults (Anthropic).",
  },
  {
    id: "taste-skill",
    name: "Taste Skill (design-taste-frontend)",
    repo: "Leonxlnx/taste-skill",
    url: "https://github.com/Leonxlnx/taste-skill",
    match: ["taste-skill"],
    blurb: "Anti-slop gate — real photos, hero moments, quiet micro-interactions, pass the checker.",
  },
  {
    id: "unslop",
    name: "Unslop",
    repo: "heydamir/unslop",
    url: "https://github.com/heydamir/unslop",
    match: ["skills/unslop", "/unslop/"],
    blurb: "Turns vibecoded AI-looking UI into a designed interface — spacing, color, type, copy, motion.",
  },
  {
    id: "ui-ux-pro-max",
    name: "UI/UX Pro Max",
    repo: "nextlevelbuilder/ui-ux-pro-max-skill",
    url: "https://github.com/nextlevelbuilder/ui-ux-pro-max-skill",
    match: ["ui-ux-pro-max", "marketplaces/ui-ux-pro-max-skill"],
    blurb: "Design-system generator — pick style, palette and font pairing from the database.",
  },
  // Video / audio editing skills and tools.
  {
    id: "remotion",
    name: "Remotion",
    repo: "remotion-dev/remotion",
    url: "https://github.com/remotion-dev/remotion",
    match: ["remotion"],
    blurb: "Make videos programmatically with React — 14 skills (create, render, captions, maps, studio…).",
  },
  {
    id: "voicestudio",
    name: "VoiceStudio",
    repo: "debpalash/VoiceStudio",
    url: "https://github.com/debpalash/VoiceStudio",
    match: ["voicestudio"],
    blurb: "Open-source local ElevenLabs alternative — voice cloning, design, dubbing, transcription, audiobooks.",
  },
  {
    id: "whisperx",
    name: "WhisperX",
    repo: "m-bain/whisperX",
    url: "https://github.com/m-bain/whisperX",
    match: ["whisperx", "whisperX"],
    blurb: "Fast ASR with word-level timestamps and speaker diarization (70x realtime).",
  },
  {
    id: "ffmpeg",
    name: "FFmpeg",
    repo: "FFmpeg/FFmpeg",
    url: "https://github.com/FFmpeg/FFmpeg",
    match: ["ffmpeg"],
    blurb: "Multimedia toolkit — video/audio conversion, filtering, streaming, format processing.",
  },
];

// Also scan an agent's plugin marketplace skills when that agent is Claude Code, so
// skills installed through `/plugin marketplace` are visible in the router. The path
// is built from homedir() + os-specific segment, never an absolute literal, so this
// works the same on Windows/macOS/Linux. A missing dir is simply skipped.
function marketplaceRoot() {
  if (process.platform === "win32") return join(process.env["APPDATA"] || "", "Claude", "plugins");
  if (process.platform === "darwin") return join(homedir(), "Library", "Claude", "plugins");
  return join(homedir(), ".claude", "plugins");
}

// Which featured repo (if any) a skill path belongs to.
function featuredFor(file) {
  const normalized = String(file || "").replace(/\\/g, "/").toLowerCase();
  for (const repo of FEATURED_REPOS) {
    if (repo.match.some((m) => normalized.includes(m.toLowerCase()))) return repo.id;
  }
  return null;
}

// Recommend a small set of skills to install together, for each goal. The router
// serves this so a user who has nothing installed knows exactly what to import first.
export const FEATURED_RECOMMENDATIONS = [
  {
    id: "core-3-design",
    title: "Core 3 — build, audit, polish a UI that doesn't look AI-generated",
    skillIds: ["frontend-design", "hallmark", "impeccable"],
    blurb: "Start here for any frontend work. Three skills, used in order: frontend-design builds the interface, hallmark audits the draft, impeccable polishes the result.",
    workflow: [
      "1. frontend-design — BUILD first: create the page/component with distinctive visual design and deliberate type.",
      "2. hallmark — AUDIT next: check brand/theme coherence, material themes, browser linting and visual details against the draft.",
      "3. impeccable — POLISH last: tidy spacing, color, type, copy and motion; remove generic AI-slop patterns.",
    ],
  },
  {
    id: "design-anti-slop",
    title: "Build a UI that doesn't look AI-generated",
    skillIds: ["frontend-design", "design-taste-frontend", "hallmark", "unslop", "ui-ux-pro-max", "impeccable"],
    blurb: "frontend-design builds · taste-skill gates · hallmark audits · unslop cleans · ui-ux-pro-max generates the design system · impeccable polishes.",
  },
  {
    id: "workflow-coding",
    title: "Structured coding workflow (plan → build → review)",
    skillIds: ["superpowers"],
    blurb: "superpowers is a framework: brainstorming → writing-plans → executing-plans, then a review sub-skill.",
  },
  {
    id: "modern-web",
    title: "Modern browser APIs & accessibility",
    skillIds: ["modern-web-guidance"],
    blurb: "GoogleChrome guidance — modern web platform features, a11y baselines, current best practices.",
  },
  {
    id: "video-audio",
    title: "Video & audio production",
    skillIds: ["remotion", "voicestudio", "whisperx", "ffmpeg"],
    blurb: "Remotion builds video with React · VoiceStudio clones/dubs voices · WhisperX transcribes with timestamps · FFmpeg processes formats.",
  },
];

function skillRoots() {
  if (process.env["9ROUTER_SKILL_DISABLE"] === "1") return [];
  const roots = [];
  const override = process.env["9ROUTER_SKILL_DIR"];
  if (override) {
    for (const p of override.split(":")) if (p.trim()) roots.push(p.trim());
    return roots;
  }
  const home = homedir();
  const claudePlugins = marketplaceRoot();
  roots.push(
    join(home, ".agents", "skills"),
    join(home, ".claude", "skills"),
    join(home, ".config", "opencode", "skills"),
    // Claude Code plugin-marketplace skills: <plugins>/marketplaces/*/skills
    join(claudePlugins, "marketplaces", "egm", "skills"),
    join(claudePlugins, "marketplaces", "ui-ux-pro-max-skill", ".claude", "skills"),
    join(home, ".hermes", "skills"),
  );
  // Any other marketplace the user added via `/plugin marketplace add`.
  try {
    const mk = join(claudePlugins, "marketplaces");
    for (const m of readdirSync(mk)) {
      for (const sub of ["skills", ".claude/skills"]) {
        const p = join(mk, m, ...sub.split("/"));
        if (existsSync(p)) roots.push(p);
      }
    }
  } catch {
    /* no marketplace dir yet — fine */
  }
  // Each agent's own skill dirs are scanned shallowly too, so a skill symlinked
  // in from a marketplace (e.g. unslop -> agent-skills-src) resolves to the real
  // dir and gets picked up even if its path no longer contains "skills/".
  for (const agentDir of [
    join(home, ".agents", "skills"),
    join(home, ".hermes", "skills"),
    join(home, ".claude", "skills"),
    join(home, ".config", "opencode", "skills"),
  ]) {
    try {
      for (const e of readdirSync(agentDir, { withFileTypes: true })) {
        if (e.isDirectory() && existsSync(join(agentDir, e.name, "SKILL.md"))) {
          roots.push(join(agentDir, e.name));
        }
      }
    } catch {
      /* missing dir */
    }
  }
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
          featured: featuredFor(full),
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

export function invalidateSkillRouterCache() {
  cache = null;
}

export function getSkillRoots() {
  return skillRoots();
}

// List a directory's entries, tolerating a missing/unreadable dir.
function safeReaddir(dir) {
  try {
    return readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
}

function isSymlink(p) {
  try {
    return lstatSync(p).isSymbolicLink();
  } catch {
    return false;
  }
}

function realpath(p) {
  try {
    return realpathSync(p);
  } catch {
    return p;
  }
}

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
  // A symlinked skill dir (e.g. unslop -> agent-skills-src/unslop) is skipped by
  // readdirSync's isDirectory() check, so resolve any symlink roots explicitly.
  const home2 = homedir();
  for (const root of roots) {
    for (const e of safeReaddir(root)) {
      const full = join(root, e.name);
      if (!isSymlink(full)) continue;
      const real = realpath(full);
      if (!existsSync(join(real, "SKILL.md"))) continue;
      if (seen.has(e.name)) continue;
      try {
        const raw = readFileSync(join(real, "SKILL.md"), "utf8");
        const fm = parseFrontMatter(raw);
        let cat = "repo";
        if (root === join(home2, ".agents", "skills")) cat = "agents";
        else if (root === join(home2, ".claude", "skills")) cat = "claude";
        else if (root === join(home2, ".config", "opencode", "skills")) cat = "opencode";
        else if (root === join(home2, ".hermes", "skills")) cat = "hermes";
        else if (root.includes("egm") || root.includes("marketplaces")) cat = "egm";
        seen.add(e.name);
        rows.push({
          id: e.name,
          name: (fm.name || e.name).trim(),
          description: (fm.description || "").trim(),
          cat,
          sizeChars: raw.length,
          estTokens: Math.round(raw.length / 4),
          path: real,
          text: raw,
          featured: featuredFor(real),
        });
      } catch {
        // unreadable — skip
      }
    }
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