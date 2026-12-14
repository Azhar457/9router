// Permanently remove skill directories from the router roots.
//
// DELETE /api/cli-tools/skill-delete { ids: ["skill-a", ...] }
//
// Owner-only and path-validated: an id is resolved through the registry, so an
// id that is not a live skill cannot be used to reach an arbitrary path, and
// the resolved parent must sit inside one of the registry's own roots. A
// symlinked skill is unlinked, never followed, so the target repo survives.

import { NextResponse } from "next/server";
import { assertPayloadAuth } from "@/lib/auth/payloadAuth";
import { existsSync, lstatSync, realpathSync, rmSync, unlinkSync } from "node:fs";
import { dirname, sep } from "node:path";
import {
  getSkillRouterEntry,
  getSkillRoots,
  invalidateSkillRouterCache,
} from "open-sse/skills/skillRouterRegistry";

export const dynamic = "force-dynamic";

function safeRealpath(p) {
  try {
    return realpathSync(p);
  } catch {
    return p;
  }
}

export async function DELETE(req) {
  await assertPayloadAuth(req, (p) => p !== null && p.role === "owner");

  let body;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid JSON body" }, { status: 400 });
  }

  const ids = Array.isArray(body?.ids) ? body.ids.filter((x) => typeof x === "string") : [];
  if (!ids.length) {
    return NextResponse.json({ error: "ids array required" }, { status: 400 });
  }

  const roots = getSkillRoots().map(safeRealpath);
  const deleted = [];
  const skipped = [];

  for (const id of ids) {
    const entry = getSkillRouterEntry(id);
    if (!entry?.path || !existsSync(entry.path)) {
      skipped.push({ id, reason: "not found" });
      continue;
    }
    const parent = safeRealpath(dirname(entry.path));
    const inside = roots.some((root) => parent === root || parent.startsWith(root + sep));
    if (!inside) {
      skipped.push({ id, reason: "outside skill roots" });
      continue;
    }
    try {
      if (lstatSync(entry.path).isSymbolicLink()) unlinkSync(entry.path);
      else rmSync(entry.path, { recursive: true, force: true });
      deleted.push(id);
    } catch (e) {
      skipped.push({ id, reason: e.message });
    }
  }

  invalidateSkillRouterCache();
  return NextResponse.json({ ok: true, deleted, skipped });
}

export const POST = DELETE;
