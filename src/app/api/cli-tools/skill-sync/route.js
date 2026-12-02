import { assertPayloadAuth } from "@/lib/auth/payloadAuth";
import { syncSkills } from "open-sse/skills/syncSkills.js";

export const dynamic = "force-dynamic";

/**
 * POST /api/cli-tools/skill-sync
 *   → symlinks every registered skill into the OpenCode / Claude Code / Oh My Pi
 *     skill dirs and regenerates the Pi extension. Idempotent.
 *
 * GET /api/cli-tools/skill-sync
 *   → dry run: what would change, without writing anything.
 */
export async function POST(request) {
  if (!(await assertPayloadAuth(request))) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  const result = syncSkills();
  return Response.json(result, { status: result.ok ? 200 : 207 });
}

export async function GET(request) {
  if (!(await assertPayloadAuth(request))) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  return Response.json(syncSkills({ dryRun: true }));
}