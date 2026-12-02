#!/usr/bin/env node
// E2E test for the Skill Router sync.
//
//   1. dry run  — what would change
//   2. real sync
//   3. verify each target can resolve a skill's SKILL.md and read its front matter
//   4. verify the Pi extension is valid TypeScript-shaped and contains the entry
//
// Exit 0 = all pass. Usage: node scripts/skill-router-e2e.mjs [--keep]

import { existsSync, readFileSync, lstatSync, readlinkSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { getSkillRouterEntries } from "../open-sse/skills/skillRouterRegistry.js";
import { syncSkills } from "../open-sse/skills/syncSkills.js";

const PROBE = "impeccable";
let failures = 0;

function check(name, cond, detail = "") {
  if (cond) {
    console.log(`  ✓ ${name}`);
  } else {
    failures++;
    console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

console.log("\n[1] Registry");
const rows = getSkillRouterEntries();
check("registry is non-empty", rows.length > 0, `${rows.length} rows`);
const probe = rows.find((r) => r.id === PROBE);
check(`probe skill "${PROBE}" exists`, !!probe);
check("probe has a description", !!probe?.description, probe?.description?.slice(0, 60));
check("every row has a cat", rows.every((r) => typeof r.cat === "string" && r.cat));
const byCat = {};
for (const r of rows) byCat[r.cat] = (byCat[r.cat] || 0) + 1;
console.log(`    categories: ${Object.entries(byCat).map(([k, v]) => `${k}=${v}`).join(", ")}`);

console.log("\n[2] Dry run");
const dry = syncSkills({ dryRun: true });
check("dry run reports no writes", dry.summary.startsWith("Dry run"), dry.summary);

console.log("\n[3] Real sync");
const res = syncSkills();
check("sync ok", res.ok, res.errors?.join("; "));
check("sync created links", res.targets.some((t) => (t.created || 0) > 0) || res.rows > 0, res.summary);
for (const t of res.targets) {
  console.log(`    ${t.id}: ${t.kind} → ${t.dir}${t.file ? ` (${t.file})` : ""} created=${t.created || 0} ok=${t.ok || 0}`);
}

console.log("\n[4] Per-agent resolution");
const targets = [
  { id: "opencode", dir: join(homedir(), ".config", "opencode", "skills") },
  { id: "claude-code", dir: join(homedir(), ".claude", "skills") },
  { id: "omp", dir: join(homedir(), ".omp", "agent", "skills") },
];
for (const t of targets) {
  const linkPath = join(t.dir, PROBE);
  check(`${t.id}: link exists`, existsSync(linkPath), linkPath);
  let isLink = false;
  let target = "";
  try {
    const st = lstatSync(linkPath);
    isLink = st.isSymbolicLink();
    if (isLink) target = readlinkSync(linkPath);
  } catch { /* reported by the exists check */ }
  const skillFile = join(linkPath, "SKILL.md");
  const readable = existsSync(skillFile);
  check(`${t.id}: SKILL.md readable through the link`, readable);
  if (readable) {
    const head = readFileSync(skillFile, "utf8").slice(0, 400);
    check(`${t.id}: front matter has a name`, /^---[\s\S]*?name:/m.test(head));
    // A real directory here means the agent keeps its own copy and the router
    // does NOT manage it (sync never clobbers). Report it, don't fail on it.
    if (!isLink) {
      console.log(`    ℹ ${t.id}: "${PROBE}" is a real dir (not router-managed) — readable, but edits won't propagate`);
    } else {
      check(`${t.id}: points at the registry path`, target === probe?.path, target);
    }
  }
}

console.log("\n[5] Pi extension");
const piFile = join(homedir(), ".pi", "agent", "extensions", "skills.ts");
check("pi extension written", existsSync(piFile), piFile);
if (existsSync(piFile)) {
  const src = readFileSync(piFile, "utf8");
  check("pi extension exports SKILLS", /export const SKILLS: SkillRouterEntry\[\]/.test(src));
  check("pi extension has the probe entry", src.includes(`id: "${PROBE}"`));
  check("pi extension entry count matches registry", (src.match(/^\s*\{ id: "/gm) || []).length === rows.length,
    `${(src.match(/^\s*\{ id: "/gm) || []).length} vs ${rows.length}`);
}

console.log(`\n${failures === 0 ? "PASS" : "FAIL"} — ${failures} failure(s)\n`);
process.exit(failures === 0 ? 0 : 1);