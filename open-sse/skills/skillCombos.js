// User-defined skill combos.
//
// Why: 1269 skills is far too many to pick from one at a time. A combo is a named
// group of skill ids the user can apply to an agent in one click — the skill analogue
// of 9Router's model combos. Combos are per-machine state, never committed.
//
// Storage: ~/.9router/skill-router/combos.json (override with 9ROUTER_SKILL_COMBOS).
// Shape: { version: 1, combos: [{ id, name, skillIds: [...], createdAt }] }
//
// Rules that keep this safe:
//   - a missing file or unreadable JSON means "no combos" (fail-open)
//   - ids are matched exactly against the registry at apply time; unknown ids are
//     ignored rather than failing the whole combo
//   - names are validated to a conservative charset so they are safe in a URL and a
//     filename

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";

const VALID_NAME = /^[a-zA-Z0-9_.-]{1,48}$/;

const statePath = () => {
  const override = process.env["9ROUTER_SKILL_COMBOS"];
  if (override) return override;
  return join(homedir(), ".9router", "skill-router", "combos.json");
};

let cache = null;

const empty = () => ({ version: 1, combos: [] });

function load() {
  if (cache) return cache;
  const file = statePath();
  if (!existsSync(file)) {
    cache = empty();
    return cache;
  }
  try {
    const parsed = JSON.parse(readFileSync(file, "utf8"));
    const combos = Array.isArray(parsed?.combos) ? parsed.combos : [];
    cache = {
      version: 1,
      combos: combos
        .filter((c) => c && typeof c.name === "string" && Array.isArray(c.skillIds))
        .map((c) => ({
          id: String(c.id || c.name),
          name: String(c.name),
          skillIds: c.skillIds.filter((s) => typeof s === "string" && s),
          createdAt: c.createdAt || null,
        })),
    };
  } catch {
    cache = empty();
  }
  return cache;
}

function persist() {
  const file = statePath();
  try {
    mkdirSync(join(file, ".."), { recursive: true });
    writeFileSync(file, JSON.stringify(cache, null, 2), "utf8");
    return true;
  } catch {
    // read-only home — keep the change in memory for this process only
    return false;
  }
}

export function listCombos() {
  return load().combos;
}

export function getCombo(idOrName) {
  const key = String(idOrName || "");
  return load().combos.find((c) => c.id === key || c.name === key) || null;
}

export function createCombo({ name, skillIds }) {
  if (typeof name !== "string" || !VALID_NAME.test(name)) {
    return { error: "name must be 1-48 chars of letters, numbers, -, _ or ." };
  }
  if (!Array.isArray(skillIds) || skillIds.length === 0) {
    return { error: "skillIds must be a non-empty array" };
  }
  const state = load();
  const existing = state.combos.find((c) => c.name === name);
  const clean = [...new Set(skillIds.filter((s) => typeof s === "string" && s))];
  if (existing) {
    existing.skillIds = clean;
    persist();
    return { combo: existing, updated: true };
  }
  const combo = {
    id: name,
    name,
    skillIds: clean,
    createdAt: new Date().toISOString(),
  };
  state.combos.push(combo);
  persist();
  return { combo, created: true };
}

export function deleteCombo(idOrName) {
  const state = load();
  const key = String(idOrName || "");
  const idx = state.combos.findIndex((c) => c.id === key || c.name === key);
  if (idx === -1) return false;
  state.combos.splice(idx, 1);
  persist();
  return true;
}

export const getCombosPath = () => statePath();