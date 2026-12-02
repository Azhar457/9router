// Per-agent skill on/off switches.
//
// GET  /api/cli-tools/skill-toggle?agent=<id>            → { agentId, disabled: [...] }
// POST /api/cli-tools/skill-toggle { agentId, skillId, enabled }
// POST /api/cli-tools/skill-toggle { agentId, skillIds: [...], enabled }
//
// The state file lives next to the other 9Router data (~/.9router/skill-router/agents.json
// or 9ROUTER_SKILL_STATE), so it is per-machine and never committed. A disabled skill is
// still listed by the registry — only the sync skips it, and the agent-facing index
// (?agent=<id>) filters it out.

import { NextResponse } from "next/server";
import { assertPayloadAuth } from "@/lib/auth/payloadAuth";
import {
  setSkillEnabled,
  setAgentSkills,
  getAgentState,
  AGENT_IDS_EXPORTED,
} from "open-sse/skills/enabledSkills";

export const dynamic = "force-dynamic";

export async function GET(req) {
  await assertPayloadAuth(req, (p) => p !== null && p.role === "owner");
  const agentId = req.nextUrl.searchParams.get("agent");
  if (!agentId) {
    return NextResponse.json({ error: "agent is required" }, { status: 400 });
  }
  if (!AGENT_IDS_EXPORTED.includes(agentId) && agentId !== "claude-code") {
    return NextResponse.json(
      { error: `Unknown agent "${agentId}". Allowed: ${AGENT_IDS_EXPORTED.join(", ")}, claude-code` },
      { status: 400 }
    );
  }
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

  const { agentId, skillId, skillIds, enabled } = body || {};
  if (!agentId || (!AGENT_IDS_EXPORTED.includes(agentId) && agentId !== "claude-code")) {
    return NextResponse.json(
      { error: `Unknown agent "${agentId}". Allowed: ${AGENT_IDS_EXPORTED.join(", ")}, claude-code` },
      { status: 400 }
    );
  }
  if (typeof enabled !== "boolean") {
    return NextResponse.json({ error: "enabled must be a boolean" }, { status: 400 });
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