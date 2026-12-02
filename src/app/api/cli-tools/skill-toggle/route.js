// Per-agent and global skill on/off switches.
//
// Forking semantics:
//   root (global)   — skill invisible to ALL agents when disabled here
//   branch (agent)  — skill invisible to that one agent
//   cascade         — root disabled → branch inherits automatically
//
// GET  /api/cli-tools/skill-toggle?agent=<id>            → { agentId, disabled: [...] }
// GET  /api/cli-tools/skill-toggle?agent=<id>&combined=1 → { globallyDisabled, agentDisabled }
// POST /api/cli-tools/skill-toggle { agentId, skillId, enabled }
// POST /api/cli-tools/skill-toggle { agentId, skillIds: [...], enabled }
// POST /api/cli-tools/skill-toggle { agentId: "all", skillIds, enabled }  → per-agent (all 5)
// POST /api/cli-tools/skill-toggle { global: true, skillId(s), enabled }  → root level
//
// The agent-facing index (?agent=X) filters out globally-disabled skills and
// reports them so agents can log "removed globally" instead of a silent 404.

import { NextResponse } from "next/server";
import { assertPayloadAuth } from "@/lib/auth/payloadAuth";
import {
  setSkillEnabled,
  setAgentSkills,
  setSkillGlobalEnabled,
  setAgentSkillsGlobal,
  getAgentState,
  getCombinedState,
  getGlobalState,
  AGENT_IDS_EXPORTED,
} from "open-sse/skills/enabledSkills";

export const dynamic = "force-dynamic";

function validAgent(id) {
  return AGENT_IDS_EXPORTED.includes(id) || id === "claude-code" || id === "all";
}

export async function GET(req) {
  await assertPayloadAuth(req, (p) => p !== null && p.role === "owner");
  const agentId = req.nextUrl.searchParams.get("agent");
  if (!agentId || !validAgent(agentId)) {
    return NextResponse.json(
      { error: `agent is required. Allowed: ${AGENT_IDS_EXPORTED.join(", ")} (or "all")` },
      { status: 400 },
    );
  }
  if (agentId === "all") {
    // Return per-agent disabled lists for all 5 agents + global
    const agents = {};
    for (const id of AGENT_IDS_EXPORTED) {
      agents[id] = getAgentState(id);
    }
    return NextResponse.json({ agents, global: getGlobalState() });
  }
  const combined = req.nextUrl.searchParams.get("combined") === "1";
  if (combined) return NextResponse.json(getCombinedState(agentId));
  return NextResponse.json(getAgentState(agentId));
}

export async function POST(req) {
  await assertPayloadAuth(req, (p) => p !== null && p.role === "owner");
  let body;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid JSON body" }, { status: 400 });
  }

  const { agentId, skillId, skillIds, enabled, global } = body || {};
  if (typeof enabled !== "boolean") {
    return NextResponse.json({ error: "enabled must be a boolean" }, { status: 400 });
  }

  // Root level (global) toggle
  if (global === true) {
    if (typeof skillId === "string" && skillId) {
      setSkillGlobalEnabled(skillId, enabled);
      return NextResponse.json({ ok: true, global: true, skillId, enabled });
    }
    if (Array.isArray(skillIds)) {
      setAgentSkillsGlobal(skillIds, enabled);
      return NextResponse.json({ ok: true, global: true, count: skillIds.length, enabled });
    }
    return NextResponse.json({ error: "skillId or skillIds required for global toggle" }, { status: 400 });
  }

  // Per-agent toggle
  if (!agentId || !validAgent(agentId)) {
    return NextResponse.json(
      { error: `Unknown agent "${agentId}". Allowed: ${AGENT_IDS_EXPORTED.join(", ")}, claude-code, all` },
      { status: 400 },
    );
  }

  // agentId: "all" → apply to every agent individually
  if (agentId === "all") {
    if (!Array.isArray(skillIds)) {
      return NextResponse.json({ error: 'skillIds array required when agentId="all"' }, { status: 400 });
    }
    const results = {};
    for (const id of AGENT_IDS_EXPORTED) {
      setAgentSkills(id, skillIds, enabled);
      results[id] = true;
    }
    return NextResponse.json({ ok: true, agentId: "all", count: skillIds.length, enabled, agents: results });
  }

  if (Array.isArray(skillIds)) {
    setAgentSkills(agentId, skillIds, enabled);
    return NextResponse.json({ ok: true, agentId, count: skillIds.length, enabled });
  }
  if (typeof skillId === "string" && skillId) {
    setSkillEnabled(agentId, skillId, enabled);
    return NextResponse.json({ ok: true, agentId, skillId, enabled });
  }
  return NextResponse.json({ error: "skillId or skillIds is required" }, { status: 400 });
}
