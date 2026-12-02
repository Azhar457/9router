import { assertPayloadAuth } from "@/lib/auth/payloadAuth";
import {
  getSkillRouterEntries,
  getSkillRouterEntry,
  FEATURED_REPOS,
} from "open-sse/skills/skillRouterRegistry.js";
import { isSkillEnabled } from "open-sse/skills/enabledSkills.js";

export const dynamic = "force-dynamic";

/**
 * GET /api/developer/skill-router
 *   → plain-text index: one line per skill (id — description (size))
 *
 * GET /api/developer/skill-router?skill=<id>
 *   → full markdown of that SKILL.md as text/plain
 *
 * GET /api/developer/skill-router?format=json
 *   → metadata rows only (for the dashboard table)
 *
 * Pointer mode: the skill text is never inlined into a prompt — the agent
 * fetches /api/developer/skill-router?skill=<id> when it needs one, so a skill
 * costs tokens only on the turns that use it.
 */
export async function GET(request) {
  if (!(await assertPayloadAuth(request))) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const url = new URL(request.url);
  const skill = url.searchParams.get("skill");
  const format = url.searchParams.get("format");

  if (skill) {
    const row = getSkillRouterEntry(skill);
    if (!row) {
      return new Response(`Unknown skill: ${skill}`, {
        status: 404,
        headers: { "Content-Type": "text/plain; charset=utf-8" },
      });
    }
    return new Response(row.text, {
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }

  const rows = getSkillRouterEntries();

  if (format === "json") {
    const agent = url.searchParams.get("agent");
    return Response.json({
      total: rows.length,
      featured: FEATURED_REPOS,
      rows: rows.map((r) => {
        const row = {
          id: r.id,
          name: r.name,
          description: r.description,
          cat: r.cat,
          sizeChars: r.sizeChars,
          estTokens: r.estTokens,
          featured: r.featured || null,
        };
        // Per-agent view: the dashboard asks with ?agent=<id> to draw the on/off
        // switches. Omitting it keeps the agent-facing index cheap.
        if (agent) row.enabled = isSkillEnabled(agent, r.id);
        return row;
      }),
    });
  }

  // Agent-facing index. `?agent=<id>` narrows it to the skills that agent has enabled,
  // which is what makes "bring your own entire skill to another agent" safe: an agent
  // only ever sees the slice it was given, never all 358.
  const agent = url.searchParams.get("agent");
  const visible = agent ? rows.filter((r) => isSkillEnabled(agent, r.id)) : rows;
  const lines = visible.map(
    (s) => `- ${s.id} — ${s.description || s.name} (${(s.sizeChars / 1024).toFixed(1)}k)`
  );
  return new Response(
    `Skill Router index (${lines.length} skills${agent ? ` for ${agent}` : ""})\n\n${lines.join("\n")}\n`,
    { headers: { "Content-Type": "text/plain; charset=utf-8" } }
  );
}