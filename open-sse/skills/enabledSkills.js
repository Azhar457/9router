// Global + per-agent skill enable/disable state — forking semantics.
//
// Two layers, one state file:
//
//   root (global)   ~/.9router/skill-router/globals.json
//     "disabled": [ "unslop", "ui-styling", ... ]
//
//   branch (per-agent)  ~/.9router/skill-router/agents.json  (existing)
//     "agents": { "claude": [...], "omp": [...], ... }
//
// Cascade rule (forking):
//   root disabled  → all branches inherit (skill invisible to every agent)
//   branch disabled → only that agent loses the skill
//   root enabled   → branches still apply their own overrides
//
// If root pulls a skill (cabeut akar), all branches silently drop it from
// their visible set — no need to clean each branch individually.
//
// Agent-facing index (?agent=X) reports `globalsDisabled` so agents can log
// "skill X was removed globally, stop looking for it" instead of a silent 404.
//
// Fail-open: missing or unreadable JSON means everything enabled.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";

const AGENT_IDS = ["opencode", "claude", "omp", "pi", "hermes"];
const ALIASES = { "claude-code": "claude" };
const canon = (agentId) => ALIASES[agentId] || agentId;

// ---- file paths -------------------------------------------------------
const statePath = () => {
  const override = process.env["9ROUTER_SKILL_STATE"];
  if (override) return override;
  return join(homedir(), ".9router", "skill-router", "agents.json");
};

const globalPath = () => {
  const override = process.env["9ROUTER_SKILL_GLOBALS"];
  if (override) return override;
  return join(homedir(), ".9router", "skill-router", "globals.json");
};

// ---- per-agent cache (existing) ---------------------------------------
let cache = null;
const emptyState = () => ({ version: 1, agents: {} });

function load() {
  if (cache) return cache;
  const file = statePath();
  if (!existsSync(file)) {
    cache = emptyState();
    return cache;
  }
  try {
    const parsed = JSON.parse(readFileSync(file, "utf8"));
    cache = {
      version: 1,
      agents: parsed && typeof parsed.agents === "object" && parsed.agents ? parsed.agents : {},
    };
  } catch {
    cache = emptyState();
  }
  return cache;
}

function persist() {
  const file = statePath();
  try {
    mkdirSync(join(file, ".."), { recursive: true });
    writeFileSync(file, JSON.stringify(cache, null, 2), "utf8");
  } catch {
    // read-only home — in-memory fallback
  }
}

const disabledSet = (agentId) => {
  const list = load().agents[canon(agentId)];
  return new Set(Array.isArray(list) ? list : []);
};

// ---- global (root) layer -----------------------------------------------
let globalCache = null;

function loadGlobal() {
  if (globalCache) return globalCache;
  const file = globalPath();
  if (!existsSync(file)) {
    globalCache = { version: 1, disabled: [] };
    return globalCache;
  }
  try {
    const parsed = JSON.parse(readFileSync(file, "utf8"));
    globalCache = {
      version: 1,
      disabled: Array.isArray(parsed?.disabled) ? parsed.disabled : [],
    };
  } catch {
    globalCache = { version: 1, disabled: [] };
  }
  return globalCache;
}

function persistGlobal() {
  const file = globalPath();
  try {
    mkdirSync(join(file, ".."), { recursive: true });
    writeFileSync(file, JSON.stringify(globalCache, null, 2), "utf8");
  } catch {
    // read-only home — in-memory fallback
  }
}

const globalDisabledSet = () => new Set(loadGlobal().disabled);

// ---- public API --------------------------------------------------------

/**
 * Per-agent only (branch level). Does NOT include root cascade.
 */
export const isSkillEnabledForAgent = (agentId, skillId) =>
  !disabledSet(canon(agentId)).has(skillId);

/**
 * Root-only check: is this skill globally disabled (pulled at the root)?
 */
export const isSkillGloballyDisabled = (skillId) =>
  globalDisabledSet().has(skillId);

/**
 * Effective visibility: a skill is visible to an agent only when it is
 * NOT globally disabled AND NOT agent-disabled.
 */
export const isSkillVisible = (agentId, skillId) =>
  !isSkillGloballyDisabled(skillId) && !disabledSet(canon(agentId)).has(skillId);

// Backward-compat alias
export const isSkillEnabled = isSkillVisible;

/**
 * Set a skill enabled/disabled for one agent (branch level).
 * Root layer is not touched.
 */
export function setSkillEnabled(agentId, skillId, enabled) {
  if (!AGENT_IDS.includes(canon(agentId)) || typeof skillId !== "string" || !skillId)
    return false;
  const id = canon(agentId);
  const state = load();
  if (!state.agents[id]) state.agents[id] = [];
  const list = new Set(state.agents[id]);
  if (enabled) list.delete(skillId);
  else list.add(skillId);
  state.agents[id] = [...list].sort();
  persist();
  return true;
}

export function setAgentSkills(agentId, skillIds, enabled) {
  if (!AGENT_IDS.includes(canon(agentId)) || !Array.isArray(skillIds)) return false;
  const id = canon(agentId);
  const state = load();
  if (!state.agents[id]) state.agents[id] = [];
  const list = new Set(state.agents[id]);
  for (const sid of skillIds) {
    if (typeof sid !== "string" || !sid) continue;
    if (enabled) list.delete(sid);
    else list.add(sid);
  }
  state.agents[id] = [...list].sort();
  persist();
  return true;
}

/**
 * Root level: disable a skill globally. All agent branches immediately lose
 * access (cascade). The skill is NOT removed from the registry — it just
 * becomes invisible to every agent until re-enabled at root.
 */
export function setSkillGlobalEnabled(skillId, enabled) {
  if (typeof skillId !== "string" || !skillId) return false;
  const g = loadGlobal();
  const set = new Set(g.disabled);
  if (enabled) set.delete(skillId);
  else set.add(skillId);
  g.disabled = [...set].sort();
  persistGlobal();
  return true;
}

export function setAgentSkillsGlobal(skillIds, enabled) {
  if (!Array.isArray(skillIds)) return false;
  const g = loadGlobal();
  const set = new Set(g.disabled);
  for (const sid of skillIds) {
    if (typeof sid !== "string" || !sid) continue;
    if (enabled) set.delete(sid);
    else set.add(sid);
  }
  g.disabled = [...set].sort();
  persistGlobal();
  return true;
}

/**
 * Root state: which skills are globally disabled.
 */
export const getGlobalState = () => ({
  disabled: [...globalDisabledSet()],
});

/**
 * Agent state (branch level).
 */
export const getAgentState = (agentId) => ({
  agentId,
  disabled: [...disabledSet(canon(agentId))],
  enabledCount: null,
});

/**
 * Combined view for the dashboard / agent-facing index:
 *   { globallyDisabled: [...], agentDisabled: [...], visible: [...] }
 */
export const getCombinedState = (agentId) => {
  const g = getGlobalState();
  const a = getAgentState(agentId);
  return {
    agentId: canon(agentId),
    globallyDisabled: g.disabled,
    agentDisabled: a.disabled,
  };
};

export const getStatePath = () => statePath();
export const getGlobalPath = () => globalPath();
export const AGENT_IDS_EXPORTED = AGENT_IDS;
