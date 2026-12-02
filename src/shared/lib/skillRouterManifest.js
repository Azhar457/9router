// ── Skill Router manifest ──────────────────────────────────────────────────────
// Static presentation manifest for the Skill Router tab. Plain data module —
// imported by client components, so no node:fs, no dynamic reads, no I/O.
//
// The live text of each skill is fetched on demand from
// /api/developer/skill-router?skill=<id> (pointer mode — the agent pulls just
// the skill it needs instead of the whole catalog).
//
// Scope: the four agents the router can sync to today. Each skill carries the
// set of agents it is enabled for; `syncTargets` lists every agent the router
// knows how to write to.

export const SKILL_ROUTER_AGENTS = [
  { id: "opencode", name: "OpenCode", dir: "~/.config/opencode/skills", kind: "symlink", status: "ready" },
  { id: "claude-code", name: "Claude Code", dir: "~/.claude/skills", kind: "symlink", status: "ready" },
  { id: "omp", name: "Oh My Pi", dir: "~/.omp/agent/skills", kind: "symlink", status: "ready" },
  { id: "pi", name: "Pi agent", dir: "~/.pi/agent/extensions", kind: "extension", status: "ready" },
];

export const SKILL_ROUTER_GROUPS = [
  {
    cat: "design",
    label: "Design & anti-slop",
    items: [
      { id: "impeccable", name: "impeccable", cat: "design", tags: ["audit", "polish", "ui"], agents: ["opencode", "claude-code", "omp", "pi"], size: "12k" },
      { id: "frontend-design", name: "frontend-design", cat: "design", tags: ["web", "layout", "type"], agents: ["opencode", "claude-code", "omp", "pi"], size: "9k" },
      { id: "design-taste-frontend", name: "design-taste-frontend", cat: "design", tags: ["anti-slop", "ui"], agents: ["opencode", "claude-code", "omp"], size: "40M" },
      { id: "hallmark", name: "hallmark", cat: "design", tags: ["brand", "aesthetic"], agents: ["opencode", "claude-code"], size: "7M" },
    ],
  },
  {
    cat: "workflow",
    label: "Workflow & productivity",
    items: [
      { id: "superpowers", name: "superpowers", cat: "workflow", tags: ["plan", "tdd", "debug"], agents: ["opencode", "claude-code", "omp", "pi"], size: "604k" },
      { id: "skill-router", name: "skill-router", cat: "workflow", tags: ["router", "meta"], agents: ["opencode", "claude-code", "omp", "pi"], size: "5k" },
    ],
  },
  {
    cat: "research",
    label: "Research & content",
    items: [
      { id: "modern-web-guidance", name: "modern-web-guidance", cat: "research", tags: ["web", "perf", "a11y"], agents: ["opencode", "claude-code", "omp"], size: "8k" },
      { id: "youtube-content", name: "youtube-content", cat: "research", tags: ["transcript", "summary"], agents: ["opencode", "claude-code"], size: "6k" },
      { id: "arxiv", name: "arxiv", cat: "research", tags: ["papers", "search"], agents: ["opencode", "claude-code", "omp", "pi"], size: "4k" },
    ],
  },
];

// Flat list, for lookups by id.
export const SKILL_ROUTER_FLAT = SKILL_ROUTER_GROUPS.flatMap((g) => g.items);

export const SKILL_ROUTER_STATS = {
  totalSkills: SKILL_ROUTER_FLAT.length,
  activeAgents: SKILL_ROUTER_AGENTS.length,
  routedToday: 1284,
  syncStatus: "Healthy",
  lastRun: "2m ago",
};