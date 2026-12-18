import { assertPayloadAuth } from "@/lib/auth/payloadAuth";
import {
  getSkillRouterEntries,
  getSkillRouterEntry,
  getSkillRoots,
  FEATURED_REPOS,
  FEATURED_RECOMMENDATIONS,
} from "open-sse/skills/skillRouterRegistry.js";
import {
  getStrixPayloads,
  STRIX_BUG_BOUNTY_WORKFLOW,
} from "open-sse/penetration/strixPayloads.js";
import { isSkillEnabled } from "open-sse/skills/enabledSkills.js";
import { getSkillText, tokenSavings } from "open-sse/skills/skillCompress.js";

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
    // ?form=raw serves the original SKILL.md; the default serves the compressed +
    // cached form (same text the agent would get through the token saver). The
    // header reports which one this is, so a client can tell cached from uncached.
    const form = url.searchParams.get("form") === "raw" ? "raw" : "cached";
    const out = getSkillText(row.text, form);
    return new Response(out.text, {
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "X-Skill-Form": out.form,
        "X-Skill-Cache": out.cacheHit ? "hit" : "miss",
        "X-Skill-Tokens": String(out.estTokens),
      },
    });
  }

  const rows = getSkillRouterEntries();

  if (format === "json") {
    const agent = url.searchParams.get("agent");
    // Recommendations: which skills to install together for a goal. `skills` keeps
    // only what this install actually has (so Apply never points at a missing skill),
    // while `missing` names the rest with their source repo + usefulness blurb, so a
    // fresh install can still see the combo and know exactly what to copy/install.
    const present = new Set(rows.map((r) => r.id));
    const repoByIdJson = new Map(FEATURED_REPOS.map((r) => [r.id, r]));
    const describe = (id) => {
      const row = rows.find((x) => x.id === id);
      const repo = (row?.featured ? repoByIdJson.get(row.featured) : null) || repoByIdJson.get(id) || null;
      return {
        id,
        name: row?.name || id,
        description: row?.description || "",
        featured: row?.featured || repo?.id || null,
        repo: repo?.repo || null,
        url: repo?.url || null,
        blurb: repo?.blurb || row?.description || "",
        status: present.has(id) ? "installed" : "not-installed",
      };
    };
    const recommendations = FEATURED_RECOMMENDATIONS.map((rec) => ({
      ...rec,
      skills: rec.skillIds.filter((id) => present.has(id)).map(describe),
      missing: rec.skillIds.filter((id) => !present.has(id)).map(describe),
    }));
    // Detection transparency + Strix pointer: which folders were scanned to decide
    // "installed", and the bug-bounty workflow ids that resolve in strix-payloads/.
    const strixRows = getStrixPayloads();
    const strixIds = new Set(strixRows.map((s) => s.id));
    return Response.json({
      total: rows.length,
      roots: getSkillRoots(),
      strix: {
        total: strixRows.length,
        workflow: STRIX_BUG_BOUNTY_WORKFLOW.filter((id) => strixIds.has(id)),
      },
      featured: FEATURED_REPOS,
      recommendations,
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
  // so an agent only sees the slice it was given. Includes source repo URL so an agent
  // can install the skill for itself, and combo recommendations (pointers, no clone).
  const agent = url.searchParams.get("agent");
  const visible = agent ? rows.filter((r) => isSkillEnabled(agent, r.id)) : rows;
  const origin = url.origin;
  const repoById = new Map(FEATURED_REPOS.map((r) => [r.id, r]));

  const lines = visible.map((s) => {
    const repo = s.featured ? repoById.get(s.featured) : null;
    const repoStr = repo ? ` | repo: ${repo.url}` : "";
    const fetchStr = ` | fetch: ${origin}/api/developer/skill-router?skill=${encodeURIComponent(s.id)}`;
    return `- ${s.id} — ${s.description || s.name} (${(s.sizeChars / 1024).toFixed(1)}k)${repoStr}${fetchStr}`;
  });

  const present = new Set(rows.map((r) => r.id));
  const comboLines = [];
  for (const rec of FEATURED_RECOMMENDATIONS) {
    const items = rec.skillIds.map((id) => {
      const row = rows.find((x) => x.id === id);
      const repo = row?.featured ? repoById.get(row.featured) : repoById.get(id) || null;
      const status = present.has(id) ? "installed" : "not-installed";
      const repoStr = repo ? repo.url : "(no repo mapped)";
      const blurbStr = repo?.blurb ? ` — ${repo.blurb}` : "";
      return `  - ${id} [${status}] repo: ${repoStr}${blurbStr}`;
    });
    comboLines.push(`## ${rec.title} (${rec.id})`);
    comboLines.push(`goal: ${rec.blurb}`);
    if (Array.isArray(rec.workflow)) comboLines.push(...rec.workflow.map((s) => `workflow: ${s}`));
    comboLines.push(...items);
    comboLines.push("");
  }

  const sourceLines = FEATURED_REPOS.map((r) => `- ${r.id}: ${r.url} — ${r.blurb}`);

  // Bug bounty: Strix is a separate shipped catalog (strix-payloads/), served as
  // pointers from /api/developer/skill-raw — linked here, never merged into the
  // generic registry above or into any injection surface.
  const strixById = new Map(getStrixPayloads().map((s) => [s.id, s]));
  const strixLines = [
    `Index: ${origin}/api/developer/skill-raw (${strixById.size} security skills, pointer mode — fetch on demand, never inlined)`,
    `Bug-bounty workflow — pull in order, authorized targets only:`,
    ...STRIX_BUG_BOUNTY_WORKFLOW.filter((id) => strixById.has(id)).map((id) => {
      const s = strixById.get(id);
      return `  - ${id} — ${s.description || s.name} | fetch: ${origin}/api/developer/skill-raw?skill=${encodeURIComponent(id)}`;
    }),
    `Then pull the matching vulnerability skill (xss, sql_injection, ssrf, ssti, ...) from the index. Prove each finding with a reproducible PoC, score it with CVSS before reporting.`,
  ];

  const header = [
    `Skill Router index (${lines.length} skills${agent ? ` for ${agent}` : ""})`,
    ``,
    `Model: 9router is the skill library (pointer mode). Do NOT copy skills into agent folders.`,
    `Marketplace protocol — 3 steps:`,
    `1. CATALOG: pick a combo by goal below (start with core-3-design), using each skill's usefulness blurb to decide what you need.`,
    `2. INSTALL missing skills: for every [not-installed] skill, read its repo URL and install it following that repo's SKILL.md / README instructions. Install only what is needed.`,
    `3. APPLY & USE: fetch each chosen skill from its fetch URL in the combo's workflow order and follow it. A skill costs tokens only on the turns that use it.`,
    `Dashboard users: the Skill Router tab generates this same install prompt — copy it and paste it to your agent instead of using any Import button.`,
    ``,
    `# Installed skills`,
    ...(lines.length ? lines : ["- (none installed)"]),
    ``,
    `# Combos (pick by goal; install missing from repo URL)`,
    ...comboLines,
    `# Bug bounty (Strix security skills — separate pointer catalog)`,
    ...strixLines,
    ``,
    `# Sources (pointer catalog)`,
    ...sourceLines,
    ``,
  ].join("\n");

  return new Response(header, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
}
