// Per-agent skill enable/disable state.
//
// Why: a skill is only useful to the agent that will actually run it, and 358 skills is
// far too many to hand to every agent. Each agent row in the dashboard can switch a skill
// on or off; the state lives in ~/.9router/skill-router/agents.json (override with
// 9ROUTER_SKILL_STATE), so it survives restarts and is per-machine, never committed.
//
// Rules that keep this safe:
//   - a missing file or unreadable JSON means "everything enabled" (fail-open)
//   - a disabled skill is still listed by the registry; only the sync skips it
//   - ids are matched exactly, so a rename simply re-enables the skill

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";

const AGENT_IDS = ["opencode", "claude", "omp", "pi", "hermes"];

const statePath = () => {
  const override = process.env["9ROUTER_SKILL_STATE"];
  if (override) return override;
  return join(homedir(), ".9router", "skill-router", "agents.json");
};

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
    // read-only home — fall back to in-memory state for this process
  }
}

const disabledSet = (agentId) => {
  const list = load().agents[agentId];
  return new Set(Array.isArray(list) ? list : []);
};

export const isSkillEnabled = (agentId, skillId) => !disabledSet(agentId).has(skillId);

export function setSkillEnabled(agentId, skillId, enabled) {
  if (!AGENT_IDS.includes(agentId) || typeof skillId !== "string" || !skillId) return false;
  const state = load();
  if (!state.agents[agentId]) state.agents[agentId] = [];
  const list = new Set(state.agents[agentId]);
  if (enabled) list.delete(skillId);
  else list.add(skillId);
  state.agents[agentId] = [...list].sort();
  persist();
  return true;
}

export function setAgentSkills(agentId, skillIds, enabled) {
  if (!AGENT_IDS.includes(agentId) || !Array.isArray(skillIds)) return false;
  const state = load();
  if (!state.agents[agentId]) state.agents[agentId] = [];
  const list = new Set(state.agents[agentId]);
  for (const id of skillIds) {
    if (typeof id !== "string" || !id) continue;
    if (enabled) list.delete(id);
    else list.add(id);
  }
  state.agents[agentId] = [...list].sort();
  persist();
  return true;
}

export const getAgentState = (agentId) => ({
  agentId,
  disabled: [...disabledSet(agentId)],
  enabledCount: null,
});

export const getStatePath = () => statePath();
export const AGENT_IDS_EXPORTED = AGENT_IDS;