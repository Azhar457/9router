// User-defined skill combos: named groups of skills that can be applied to an
// agent in one click. The skill analogue of 9Router's model combos.
//
// GET    /api/cli-tools/skill-combos                  → { combos: [...] }
// POST   /api/cli-tools/skill-combos { name, skillIds }
// DELETE /api/cli-tools/skill-combos?combo=<id|name>
//
// Applying a combo to an agent is just POSTing its skillIds to /skill-toggle —
// this route only manages the combo definitions themselves.

import { NextResponse } from "next/server";
import { assertPayloadAuth } from "@/lib/auth/payloadAuth";
import {
  listCombos,
  getCombo,
  createCombo,
  deleteCombo,
} from "open-sse/skills/skillCombos";

export const dynamic = "force-dynamic";

export async function GET(req) {
  await assertPayloadAuth(req, (p) => p !== null && p.role === "owner");
  return NextResponse.json({ combos: listCombos() });
}

export async function POST(req) {
  await assertPayloadAuth(req, (p) => p !== null && p.role === "owner");
  let body;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid JSON body" }, { status: 400 });
  }
  const { name, skillIds } = body || {};
  const res = createCombo({ name, skillIds });
  if (res.error) return NextResponse.json({ error: res.error }, { status: 400 });
  return NextResponse.json({ ok: true, combo: res.combo, created: res.created });
}

export async function DELETE(req) {
  await assertPayloadAuth(req, (p) => p !== null && p.role === "owner");
  const comboId = req.nextUrl.searchParams.get("combo");
  if (!comboId) return NextResponse.json({ error: "combo is required" }, { status: 400 });
  if (!getCombo(comboId)) {
    return NextResponse.json({ error: `Combo "${comboId}" not found` }, { status: 404 });
  }
  deleteCombo(comboId);
  return NextResponse.json({ ok: true, combo: comboId });
}