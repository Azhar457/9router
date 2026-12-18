"use client";

// /dashboard/skills-router — Skill Router: pick a skill, see which of the four
// target agents it routes to, copy the fetch prompt, or sync all at once.
// Presentation layer only; the skill index + per-skill fetch live in
// /api/developer/skill-router against the local skill roots.

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Badge, Button, Card } from "@/shared/components";
import { cn } from "@/shared/utils/cn";
import {
  SKILL_ROUTER_AGENTS,
  SKILL_ROUTER_FLAT,
  SKILL_ROUTER_STATS,
} from "@/shared/lib/skillRouterManifest";
import { useCopyToClipboard } from "@/shared/hooks/useCopyToClipboard";
import { onLocaleChange, translate } from "@/i18n/runtime";

function buildRawUrl(origin, id) {
  if (!origin || !id) return "";
  return `${origin}/api/developer/skill-router?skill=${encodeURIComponent(id)}`;
}

function buildSkillPrompt(origin, id) {
  const url = buildRawUrl(origin, id);
  return url ? `Read this skill and use it: ${url}` : "";
}

function buildIndexPrompt(origin) {
  if (!origin) return "";
  return `Read this skill index and route the right skill to the right agent: ${origin}/api/developer/skill-router`;
}

// Skill source catalog: pointer list only — 9router never clones/imports on the
// user's behalf. Copy a repo URL (or select rows and copy the install prompt) and
// paste it to your agent; the agent installs from the repo when needed.
function FeaturedRepos({ repos }) {
  const [picked, setPicked] = useState(() => new Set());
  const [copied, setCopied] = useState("");

  const toggle = (id) => setPicked((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  const copy = async (text, key) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      setTimeout(() => setCopied(""), 1200);
    } catch {}
  };

  if (!repos || repos.length === 0) return null;
  const selected = repos.filter((r) => picked.has(r.id));
  const prompt = selected.length
    ? `Read these skill sources and install the skills you need for this agent:\n${selected.map((r) => `- ${r.name}: ${r.url}`).join("\n")}\n\nUse each repo's SKILL.md / README instructions. Install only what is needed.`
    : "";

  return (
    <Card
      title={translate("Skill sources (pointer catalog)")}
      subtitle={translate("Pick skills by source URL. 9router indexes pointers; agent installs from the repo when needed.")}
      icon="rocket_launch"
      elev
    >
      <div className="flex flex-col gap-3">
        <div className="overflow-x-auto rounded-lg border border-border-subtle">
          <table className="w-full min-w-[720px] text-left text-[12px]">
            <thead className="bg-surface-2/60 text-[10px] uppercase tracking-wider text-text-muted/80">
              <tr>
                <th className="w-10 px-3 py-2"></th>
                <th className="px-3 py-2">Skill / Source</th>
                <th className="px-3 py-2">Repo URL (copy)</th>
                <th className="w-28 px-3 py-2">Action</th>
              </tr>
            </thead>
            <tbody>
              {repos.map((repo) => {
                const on = picked.has(repo.id);
                return (
                  <tr key={repo.id} className={cn("border-t border-border-subtle/70 align-top", on && "bg-primary/5")}>
                    <td className="px-3 py-2">
                      <input
                        type="checkbox"
                        checked={on}
                        onChange={() => toggle(repo.id)}
                        aria-label={`Select ${repo.name}`}
                        className="mt-1 h-4 w-4 accent-[var(--primary)]"
                      />
                    </td>
                    <td className="px-3 py-2">
                      <div className="font-medium text-text-main">{repo.name}</div>
                      <div className="font-mono text-[10px] text-text-muted">{repo.repo}</div>
                      <div className="mt-0.5 text-[11px] text-text-muted">{repo.blurb}</div>
                    </td>
                    <td className="px-3 py-2">
                      <a href={repo.url} target="_blank" rel="noopener noreferrer" className="break-all font-mono text-[11px] text-primary hover:underline">
                        {repo.url}
                      </a>
                    </td>
                    <td className="px-3 py-2">
                      <button
                        type="button"
                        onClick={() => copy(repo.url, repo.id)}
                        className="rounded border border-primary/40 bg-primary/10 px-2 py-1 text-[10px] font-semibold text-primary hover:bg-primary/20"
                        title="Copy repo URL — paste it to your agent"
                      >
                        {copied === repo.id ? translate("Copied") : translate("Copy")}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="flex flex-col gap-2 rounded-md border border-border-subtle bg-surface-2/30 p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-text-main">
              {translate("Install prompt")} {selected.length > 0 ? `(${selected.length} selected)` : ""}
            </span>
            <button
              type="button"
              disabled={!prompt}
              onClick={() => copy(prompt, "__prompt")}
              className="rounded border border-border-subtle px-2 py-1 text-[10px] font-medium text-text-main hover:bg-surface-2 disabled:opacity-50"
            >
              {copied === "__prompt" ? "Copied" : "Copy prompt"}
            </button>
          </div>
          <textarea
            readOnly
            value={prompt || "Select one or more skills to generate an install prompt with URLs."}
            className="min-h-[96px] w-full rounded border border-border-subtle bg-surface px-2 py-2 font-mono text-[11px] text-text-main"
          />
        </div>

      </div>
    </Card>
  );
}

// Your-agent panel — replaces the old multi-agent "Sync to your agents" board.
// Only the agent actually detected on this machine gets a prompt; agents that are
// not installed here are not listed at all. Also explains how "installed" is
// decided (a scanned folder containing SKILL.md) and carries the Strix pointer
// for bug bounty work (strix-payloads/ → /api/developer/skill-raw, pointer mode).
function AgentRoutingPanel({ agents, agentState, catalog, roots, strixMeta }) {
  const { copied, copy } = useCopyToClipboard(2000);
  const [origin, setOrigin] = useState("");

  useEffect(() => {
    queueMicrotask(() => setOrigin(window.location.origin));
  }, []);

  // skill-agent-status keys Claude Code as "claude"; the manifest calls it "claude-code".
  const liveFor = (a) => agentState[a.id === "claude-code" ? "claude" : a.id] || null;
  const primary = agents.find((a) => liveFor(a)?.status === "connected") || agents[0];
  const primaryLive = primary ? liveFor(primary) : null;
  const detected = primaryLive?.status === "connected";
  const indexPrompt = buildIndexPrompt(origin);

  const strixWorkflow = strixMeta?.workflow || [];
  const strixPrompt = origin
    ? [
        `Use these Strix security skills for authorized bug-bounty testing. Read the index first: ${origin}/api/developer/skill-raw`,
        "",
        "Pull these in order and follow them:",
        ...strixWorkflow.map((id) => `- ${origin}/api/developer/skill-raw?skill=${encodeURIComponent(id)}`),
        "",
        "Then pull the matching vulnerability skill (xss, sql_injection, ssrf, ssti, ...) from the index. Engage only targets in scope; prove each finding with a reproducible PoC and score it (CVSS) before reporting.",
      ].join("\n")
    : "";

  return (
    <Card
      title={translate("Your agent")}
      subtitle={translate("One prompt for the agent detected on this machine — plus how skill detection and the Strix bug-bounty pointer work")}
      icon="smart_toy"
      elev
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-2">
          <p className="text-xs text-text-muted">
            {detected
              ? `${primary.name} ${translate("detected on this machine")} · ${primaryLive.path || primary.dir}`
              : `${translate("No agent detected on this machine —")} ${primary?.name || translate("your agent")} ${translate("prompt shown as the default.")}`}
          </p>
          <div className="text-xs text-text-muted">
            {translate("Paste this into")} {primary?.name || translate("your agent")}:
          </div>
          <div className="rounded bg-surface-2 px-3 py-2 font-mono text-[12px] text-text-main break-all">
            {indexPrompt || "…"}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => copy(indexPrompt, "__index__")}
              className="inline-flex items-center gap-1 rounded-md bg-primary px-3 py-1.5 text-[12px] font-medium text-white transition-colors hover:bg-primary/90"
            >
              <span className="material-symbols-outlined text-[14px]">
                {copied === "__index__" ? "check" : "content_copy"}
              </span>
              {copied === "__index__" ? translate("Copied!") : translate("Copy index prompt")}
            </button>
            <span className="text-[11px] text-text-muted">
              {translate("Global index via API — your agent decides which skills to pull and use.")}
            </span>
          </div>
        </div>

        <div className="flex flex-col gap-2 rounded-lg border border-border-subtle bg-surface-2/30 p-3">
          <h4 className="text-[11px] font-semibold uppercase tracking-wider text-text-muted/70">
            {translate("How 9Router knows a skill exists here")}
          </h4>
          <ol className="flex list-decimal flex-col gap-1 pl-4 text-[12px] leading-snug text-text-muted">
            <li>
              {translate("It scans fixed skill folders on this machine (below) for a folder containing a SKILL.md — the folder name is the skill id. No folder, no skill: it shows as not-installed with its source repo.")}
            </li>
            <li>
              {catalog.length} {translate("skills found right now.")}
            </li>
            <li>
              {translate("The index is global: 9Router lists every skill it found, and your agent itself decides which ones to pull and use — there is no per-agent skill page.")}
            </li>
          </ol>
          {Array.isArray(roots) && roots.length > 0 && (
            <div className="flex flex-col gap-0.5">
              {roots.map((r) => (
                <span key={r} className="truncate font-mono text-[10px] text-text-muted" title={r}>{r}</span>
              ))}
            </div>
          )}
        </div>

        <div className="flex flex-col gap-2 rounded-lg border border-border-subtle bg-surface-2/30 p-3">
          <h4 className="text-[11px] font-semibold uppercase tracking-wider text-text-muted/70">
            {translate("Bug bounty — Strix security skills")}
          </h4>
          <p className="text-[12px] leading-snug text-text-muted">
            {strixMeta?.total || 26} {translate("curated methodologies ship in")} <span className="font-mono">strix-payloads/</span> {translate("and are served on demand (pointer mode, never inlined). For a bounty: test the web app / API, cover the OWASP Top 10, then prove it (PoC) and score it (CVSS) before reporting.")}{" "}
            <Link href="/dashboard/strix" className="font-medium text-primary hover:underline">
              {translate("Browse all Strix skills")}
            </Link>
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => copy(strixPrompt, "__strix__")}
              disabled={!strixPrompt}
              className="inline-flex items-center gap-1 rounded-md bg-primary px-3 py-1.5 text-[12px] font-medium text-white transition-colors hover:bg-primary/90 disabled:opacity-50"
            >
              <span className="material-symbols-outlined text-[14px]">
                {copied === "__strix__" ? "check" : "content_copy"}
              </span>
              {copied === "__strix__" ? translate("Copied!") : translate("Copy bug-bounty prompt")}
            </button>
            <span className="text-[11px] text-text-muted">
              {strixWorkflow.length} {translate("workflow skills in order: test → PoC → CVSS")}
            </span>
          </div>
        </div>
      </div>
    </Card>
  );
}


export default function SkillsRouterTabClient() {
  const [selected, setSelected] = useState("");
  const [catalog, setCatalog] = useState([]);
  const [featuredRepos, setFeaturedRepos] = useState([]);
  const [recommendations, setRecommendations] = useState([]);
  const [agentState, setAgentState] = useState({});
  const [roots, setRoots] = useState([]);
  const [strixMeta, setStrixMeta] = useState(null);
  const [, setLocaleTick] = useState(0);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/developer/skill-router?format=json")
      .then((res) => (res.ok ? res.json() : { rows: [] }))
      .then((d) => {
        if (cancelled) return;
        setCatalog(Array.isArray(d.rows) ? d.rows : []);
        setFeaturedRepos(Array.isArray(d.featured) ? d.featured : []);
        setRecommendations(Array.isArray(d.recommendations) ? d.recommendations : []);
        setRoots(Array.isArray(d.roots) ? d.roots : []);
        setStrixMeta(d.strix && typeof d.strix === "object" ? d.strix : null);
      })
      .catch(() => {
        /* fail-open */
      });
    fetch("/api/cli-tools/skill-agent-status")
      .then((res) => (res.ok ? res.json() : {}))
      .then((d) => {
        if (!cancelled) setAgentState(d && typeof d === "object" ? d : {});
      })
      .catch(() => {
        /* fail-open: rows fall back to "guide" */
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => onLocaleChange(() => setLocaleTick((v) => v + 1)), []);

  const metaById = useMemo(() => {
    const map = new Map();
    for (const row of catalog) if (row?.id) map.set(row.id, row);
    return map;
  }, [catalog]);

  // Live groups from the registry (one group per source root). The static
  // manifest only supplies the curated agent-routing map; the catalog is the
  // source of truth for what exists on disk.
  const liveGroups = useMemo(() => {
    const byCat = new Map();
    for (const row of catalog) {
      const cat = row.cat || "other";
      if (!byCat.has(cat)) byCat.set(cat, []);
      byCat.get(cat).push(row);
    }
    const labels = {
      hermes: "Hermes skills",
      claude: "Claude Code skills",
      opencode: "OpenCode skills",
      egm: "EGM (Elephant-Goldfish)",
      agents: "Shared agents skills",
      repo: "Bundled skills",
      other: "Other",
    };
    return [...byCat.entries()]
      .map(([cat, rows]) => ({
        cat,
        label: labels[cat] || cat,
        rows: rows.sort((a, b) => a.name.localeCompare(b.name)),
      }))
      .sort((a, b) => b.rows.length - a.rows.length);
  }, [catalog]);

  // Library search: filter the grid by
  // name/description and the count badge shows how many are left.
  const [libQuery, setLibQuery] = useState("");
  const libRows = useMemo(() => {
    const needle = libQuery.trim().toLowerCase();
    if (!needle) return catalog;
    return catalog.filter(
      (r) =>
        (r.name || "").toLowerCase().includes(needle) ||
        (r.id || "").toLowerCase().includes(needle) ||
        (r.description || "").toLowerCase().includes(needle)
    );
  }, [catalog, libQuery]);

  const libGroups = useMemo(() => {
    const byCat = new Map();
    for (const row of libRows) {
      const cat = row.cat || "other";
      if (!byCat.has(cat)) byCat.set(cat, []);
      byCat.get(cat).push(row);
    }
    const labels = {
      hermes: "Hermes skills",
      claude: "Claude Code skills",
      opencode: "OpenCode skills",
      egm: "EGM (Elephant-Goldfish)",
      agents: "Shared agents skills",
      repo: "Bundled skills",
      other: "Other",
    };
    return [...byCat.entries()]
      .map(([cat, rows]) => ({
        cat,
        label: labels[cat] || cat,
        rows: rows.sort((a, b) => a.name.localeCompare(b.name)),
      }))
      .sort((a, b) => b.rows.length - a.rows.length);
  }, [libRows]);

  const selectedSkill = SKILL_ROUTER_FLAT.find((s) => s.id === selected) || null;

  const [loaded, setLoaded] = useState({ key: null, preview: null, error: "" });
  const [notice, setNotice] = useState("");
  const preview = loaded.key === selected ? loaded.preview : null;
  const error = loaded.key === selected ? loaded.error : "";

  const agents = SKILL_ROUTER_AGENTS;
  // skill-agent-status keys Claude Code as "claude"; the manifest calls it "claude-code".
  const connectedCount = agents.filter(
    (a) => (agentState[a.id === "claude-code" ? "claude" : a.id]?.status || "guide") === "connected"
  ).length;

  useEffect(() => {
    if (!selected) return;
    let cancelled = false;
    fetch(`/api/developer/skill-router?skill=${encodeURIComponent(selected)}`)
      .then(async (res) => {
        if (res.status === 401) throw new Error("Unauthorized");
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const text = await res.text();
        // The API reports which form it served (cached/compressed vs raw) and the
        // token count, so the badge can show real savings instead of an estimate.
        const form = res.headers.get("X-Skill-Form") || "cached";
        const cache = res.headers.get("X-Skill-Cache") || "miss";
        const tok = Number(res.headers.get("X-Skill-Tokens") || 0);
        setLoaded({
          key: selected,
          preview: {
            text,
            sizeChars: text.length,
            estTokens: tok || Math.round(text.length / 4),
            form,
            cache,
          },
          error: "",
        });
      })
      .catch((e) => {
        if (!cancelled) setLoaded({ key: selected, preview: null, error: e.message || String(e) });
      });
    return () => {
      cancelled = true;
    };
  }, [selected]);

  const copyFetchUrl = useCallback(async (skill) => {
    if (!skill?.id || typeof window === "undefined") return;
    const url = buildRawUrl(window.location.origin, skill.id);
    try {
      await navigator.clipboard.writeText(url);
      setNotice(translate("Fetch URL copied — paste it into your agent."));
    } catch {
      setNotice(translate("Clipboard unavailable — copy the URL from the address bar."));
    }
  }, []);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center gap-3">
        <h1 className="text-xl font-bold text-text-main">Skill Router</h1>
        <Badge variant="info" dot>{translate("Multi-agent skill routing")}</Badge>
      </div>

      <p className="-mt-2 text-sm text-text-muted">
        {translate("Bring your own entire skill to another agent — one index, per-agent switches, zero manual symlinks.")}
      </p>

      <FeaturedRepos repos={featuredRepos} />

      {recommendations.length > 0 && (
        <Card
          title={translate("Recommended combos")}
          subtitle={translate("What to install together — pick the combo that matches your goal")}
          icon="recommend"
        >
          <div className="flex flex-col gap-3">
            {recommendations.map((rec) => (
              <div key={rec.id} className="rounded-lg border border-border-subtle bg-surface-2/30 p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-text-main">{rec.title}</span>
                  <span className="font-mono text-[10px] text-text-muted">
                    {rec.skills.length + (rec.missing?.length || 0)} {translate("skills")}
                    {(rec.missing?.length || 0) > 0 ? ` · ${rec.missing.length} ${translate("not installed")}` : ""}
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-text-muted">{rec.blurb}</p>
                {Array.isArray(rec.workflow) && rec.workflow.length > 0 && (
                  <ol className="mt-1.5 flex flex-col gap-0.5">
                    {rec.workflow.map((step) => (
                      <li key={step} className="text-[11px] leading-snug text-text-muted">{step}</li>
                    ))}
                  </ol>
                )}
                <div className="mt-2 flex flex-wrap gap-1">
                  {rec.skills.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setSelected(s.id)}
                      title={s.blurb || s.description || s.name}
                      className="rounded border border-border-subtle px-2 py-0.5 text-[10px] font-medium text-text-main hover:bg-surface-2"
                    >
                      {s.name}
                    </button>
                  ))}
                  {(rec.missing || []).map((s) => (
                    <span
                      key={s.id}
                      title={s.url ? `${s.blurb || s.name} — ${s.url}` : s.blurb || s.name}
                      className="rounded border border-dashed border-border-subtle px-2 py-0.5 text-[10px] font-medium text-text-muted"
                    >
                      {s.name} · {translate("not installed")}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          { label: "TOTAL SKILLS", value: catalog.length || SKILL_ROUTER_STATS.totalSkills, delta: `${liveGroups.length} sources`, color: "text-emerald-500" },
          { label: "ACTIVE AGENTS", value: connectedCount, delta: "detected on this machine", color: "text-emerald-500" },
          { label: "ROUTED TODAY", value: SKILL_ROUTER_STATS.routedToday.toLocaleString(), delta: "↑ 18%", color: "text-emerald-500" },
          { label: "SYNC STATUS", value: SKILL_ROUTER_STATS.syncStatus, delta: SKILL_ROUTER_STATS.lastRun, color: "text-sky-500" },
        ].map((c) => (
          <div key={c.label} className="rounded-lg border border-border-subtle bg-surface p-4">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-text-muted/70">{c.label}</div>
            <div className="mt-1 text-2xl font-bold text-text-main">{c.value}</div>
            <div className={cn("text-[11px]", c.color)}>{c.delta}</div>
          </div>
        ))}
      </div>

      <AgentRoutingPanel
        agents={agents}
        agentState={agentState}
        catalog={catalog}
        roots={roots}
        strixMeta={strixMeta}
      />

      <Card
        title="Skill Library"
        subtitle="Click a skill to read its full text — never inlined into your agent"
        icon="account_tree"
        elev
      >
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-2">
            <input
              value={libQuery}
              onChange={(e) => setLibQuery(e.target.value)}
              placeholder={translate("Search skills by name or description…")}
              className="min-w-0 flex-1 rounded border border-border-subtle bg-surface px-2 py-1 text-[12px] text-text-main placeholder:text-text-muted/60 focus:border-primary focus:outline-none sm:max-w-sm"
            />
            <span className="font-mono text-[11px] text-text-muted">
              {libRows.length.toLocaleString("en-US")} {translate("shown")}
            </span>
          </div>

          {/* Scroll inside its own box so a long list doesn't push the preview down. */}
          <div className="max-h-[30rem] overflow-y-auto rounded-lg border border-border-subtle bg-surface/20 p-2">
            <div className="flex flex-col gap-3">
              {libGroups.map((group) => (
                <div key={group.cat} className="flex flex-col gap-2">
                  <h3 className="sticky top-0 z-10 flex items-center gap-2 bg-surface/95 px-1 py-1 text-sm font-semibold text-text-main backdrop-blur">
                    <span className="material-symbols-outlined text-[16px] text-primary">folder</span>
                    {group.label}
                    <Badge variant="info" size="sm">{group.rows.length}</Badge>
                  </h3>
                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 xl:grid-cols-3">
                    {group.rows.map((item) => (
                      <a
                        key={item.id}
                        href="/dashboard/skills-router"
                        onClick={(e) => {
                          e.preventDefault();
                          setSelected(item.id);
                        }}
                        title={item.description || item.name}
                        className={cn(
                          "flex min-w-0 flex-col gap-0.5 rounded-md border px-2 py-1.5 text-left transition-colors",
                          selected === item.id
                            ? "border-primary/50 bg-primary/10 ring-1 ring-primary/40"
                            : "border-border-subtle/70 bg-surface/40 hover:border-primary/30 hover:bg-surface-2/60"
                        )}
                      >
                        <span className="flex items-center justify-between gap-2">
                          <span className="truncate text-[13px] font-medium text-text-main">{item.name}</span>
                          <span className="shrink-0 font-mono text-[10px] text-text-muted">
                            {(item.sizeChars / 1024).toFixed(1)}k
                          </span>
                        </span>
                        {item.description && (
                          <span className="line-clamp-2 text-[11px] leading-snug text-text-muted">
                            {item.description}
                          </span>
                        )}
                      </a>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {selectedSkill && (
            <div className="flex flex-col gap-2 rounded-lg border border-primary/40 bg-primary/10 p-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="material-symbols-outlined text-[18px] text-primary">description</span>
                <span className="text-sm font-semibold text-text-main">{selectedSkill.name}</span>
                <Badge variant="info" size="sm">{selectedSkill.cat}</Badge>
                {preview?.sizeChars ? (
                  <Badge variant="warning" size="sm">
                    {preview.sizeChars.toLocaleString("en-US")} {translate("chars")} · ≈{preview.estTokens.toLocaleString("en-US")} {translate("tok")}
                  </Badge>
                ) : (
                  <Badge variant="warning" size="sm">{selectedSkill.size}</Badge>
                )}
                {preview?.form && (
                  <Badge variant={preview.form === "cached" ? "success" : "info"} size="sm">
                    {preview.form === "cached"
                      ? (preview.cache === "hit" ? translate("cached") : translate("compressed"))
                      : translate("raw")}
                  </Badge>
                )}
              </div>
              <p className="text-xs text-text-muted">
                {(metaById.get(selectedSkill.id)?.description || selectedSkill.name)}
              </p>

              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-text-muted/70">
                  Routed to
                </span>
                {(selectedSkill.agents || []).map((aid) => {
                  const agent = SKILL_ROUTER_AGENTS.find((a) => a.id === aid);
                  if (!agent) return null;
                  return (
                    <span key={aid} className="inline-flex items-center gap-1 rounded-full bg-surface-2 px-2 py-0.5 text-[11px] text-text-main">
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                      {agent.name}
                    </span>
                  );
                })}
              </div>

              {preview?.text ? (
                <>
                  <pre className="max-h-72 overflow-auto rounded-md border border-border bg-surface px-3 py-2 font-mono text-xs text-text-main">
                    {preview.text}
                  </pre>
                  {notice && (
                    <p className="text-xs text-emerald-600 dark:text-emerald-400">{notice}</p>
                  )}
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs text-text-muted">
                      {translate("Full text readable above · the agent fetches this on demand, never inlined")}.
                    </span>
                    <Button
                      variant="ghost"
                      size="sm"
                      iconRight="content_copy"
                      onClick={() => copyFetchUrl(selectedSkill)}
                    >
                      {translate("Copy fetch URL")}
                    </Button>
                  </div>
                </>
              ) : (
                error && <p className="text-xs text-red-500">{error}</p>
              )}
            </div>
          )}
        </div>
      </Card>
    </div>
  );
}