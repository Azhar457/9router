// Global (root) skill on/off switches.
//
// POST { skillId, enabled }          → toggle one skill globally
// POST { skillIds: [...], enabled } → toggle many skills globally
// GET  → { disabled: [...] }
//
// Root layer: when a skill is disabled here, it is invisible to ALL agents.
// Per-agent overrides still apply on top (branch level in skill-toggle).

import { NextResponse } from "next/server";
import { assertPayloadAuth } from "@/lib/auth/payloadAuth";
import {
  setSkillGlobalEnabled,
  setAgentSkillsGlobal,
  getGlobalState,
} from "open-sse/skills/enabledSkills";

export const dynamic = "force-dynamic";

export async function GET(req) {
  await assertPayloadAuth(req, (p) => p !== null && p.role === "owner");
  return NextResponse.json(getGlobalState());
}

export async function POST(req) {
  await assertPayloadAuth(req, (p) => p !== null && p.role === "owner");
  let body;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid JSON body" }, { status: 400 });
  }
  const { skillId, skillIds, enabled } = body || {};
  if (typeof enabled !== "boolean") {
    return NextResponse.json({ error: "enabled must be a boolean" }, { status: 400 });
  }
  if (Array.isArray(skillIds)) {
    setAgentSkillsGlobal(skillIds, enabled);
    return NextResponse.json({ ok: true, count: skillIds.length, enabled });
  }
  if (typeof skillId === "string" && skillId) {
    setSkillGlobalEnabled(skillId, enabled);
    return NextResponse.json({ ok: true, skillId, enabled });
  }
  return NextResponse.json({ error: "skillId or skillIds is required" }, { status: 400 });
}
