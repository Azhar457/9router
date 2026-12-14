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

// Live agent state from /api/cli-tools/skill-agent-status. A skill is only useful to
// the agent that will actually run it, so each row carries the roles (Hermes profiles,
// OpenCode modes, Claude/OMP subagents) that agent exposes — the router scopes by that.
const EMPTY_AGENT = { status: "guide", kind: "symlink", path: "", roles: [] };

const roleCount = (roles) => {
  if (Array.isArray(roles)) return roles.length;
  if (roles && Array.isArray(roles.roles)) return roles.roles.length;
  return 0;
};

const AGENT_STATUS_LABEL = {
  connected: "Connected",
  "not-installed": "Not installed",
  guide: "Guide",
};

// The five upstream repos, as cards that link straight to the official source, plus
// an import button (clone / zip-fallback) and a "select folder" input that imports
// skills from any local agent's skill directory.
function FeaturedRepos({ repos }) {
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [src, setSrc] = useState("");

  const doImport = async (url) => {
    setBusy(true);
    setMsg("");
    try {
      const res = await fetch(url);
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || `HTTP ${res.status}`);
      setMsg(`${d.mode === "source" ? "Imported" : "Cloned"} ${d.skillsImported} skills → ${d.path}`);
    } catch (e) {
      setMsg(`Failed: ${e.message || e}`);
    } finally {
      setBusy(false);
    }
  };

  if (!repos || repos.length === 0) return null;
  return (
    <Card
      title={translate("Pre-installed skill repos")}
      subtitle={translate("Five upstream sources — import the one you need, or link from a local agent's skill dir")}
      icon="rocket_launch"
      elev
    >
      <div className="flex flex-col gap-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {repos.map((repo) => (
            <div key={repo.id} className="flex flex-col gap-1 rounded-lg border border-border-subtle bg-surface-2/30 p-3">
              <div className="flex items-center justify-between gap-2">
                <a
                  href={repo.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-1 text-sm font-semibold text-text-main hover:text-primary"
                >
                  {repo.name}
                  <span className="material-symbols-outlined text-[14px] text-primary">open_in_new</span>
                </a>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => doImport(`/api/cli-tools/skill-import?repo=${repo.id}`)}
                  className="rounded border border-primary/40 bg-primary/10 px-2 py-0.5 text-[10px] font-semibold text-primary hover:bg-primary/20 disabled:opacity-50"
                >
                  {translate("Import")}
                </button>
              </div>
              <span className="font-mono text-[10px] text-text-muted">{repo.repo}</span>
              <span className="text-[11px] text-text-muted">{repo.blurb}</span>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2 rounded-md border border-border-subtle bg-surface-2/40 px-3 py-2">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-text-muted/70">
            {translate("Import from folder")}
          </span>
          <input
            value={src}
            onChange={(e) => setSrc(e.target.value)}
            placeholder={translate("~/.claude/skills, ~/.config/opencode/skills, /path/to/your/skills")}
            className="min-w-0 flex-1 rounded border border-border-subtle bg-surface px-2 py-1 font-mono text-[11px] text-text-main placeholder:text-text-muted/60 focus:border-primary focus:outline-none"
          />
          <button
            type="button"
            disabled={busy || !src.trim()}
            onClick={() => doImport(`/api/cli-tools/skill-import?source=${encodeURIComponent(src.trim())}`)}
            className="rounded border border-border-subtle px-3 py-1 text-[11px] font-medium text-text-main hover:bg-surface-2 disabled:opacity-50"
          >
            {translate("Link")}
          </button>
          {msg && <span className="text-[11px] text-text-muted">{msg}</span>}
        </div>
      </div>
    </Card>
  );
}

// Per-agent skill switches. The list is the live registry filtered by ?agent=<id>, so a
// skill switched off here disappears from that agent's index and is skipped by the sync —
// which is how an agent ends up with a handful of skills instead of all 358.
function AgentSkillToggles({ agentId, agentLabel }) {
  const [rows, setRows] = useState([]);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/developer/skill-router?format=json&agent=${encodeURIComponent(agentId)}`)
      .then((res) => (res.ok ? res.json() : { rows: [] }))
      .then((d) => {
        if (cancelled) return;
        setRows(Array.isArray(d.rows) ? d.rows : []);
        setMsg("");
      })
      .catch(() => {
        /* fail-open */
      });
    return () => {
      cancelled = true;
    };
  }, [agentId]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q ? rows.filter((r) => `${r.id} ${r.name} ${r.description || ""}`.toLowerCase().includes(q)) : rows;
    return list;
  }, [rows, query]);

  const enabledCount = rows.filter((r) => r.enabled !== false).length;

  const toggle = async (skillId, next) => {
    setBusy(true);
    setMsg("");
    // optimistic
    setRows((prev) => prev.map((r) => (r.id === skillId ? { ...r, enabled: next } : r)));
    try {
      const res = await fetch("/api/cli-tools/skill-toggle", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ agentId, skillId, enabled: next }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
    } catch (e) {
      setRows((prev) => prev.map((r) => (r.id === skillId ? { ...r, enabled: !next } : r)));
      setMsg(`Failed: ${e.message || e}`);
    } finally {
      setBusy(false);
    }
  };

  const setAll = async (enabled) => {
    setBusy(true);
    setMsg("");
    try {
      const res = await fetch("/api/cli-tools/skill-toggle", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ agentId, skillIds: rows.map((r) => r.id), enabled }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setRows((prev) => prev.map((r) => ({ ...r, enabled })));
    } catch (e) {
      setMsg(`Failed: ${e.message || e}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-2 rounded-md border border-border-subtle bg-surface p-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[10px] font-semibold uppercase tracking-wider text-text-muted/70">
          {translate("Skills for")} {agentLabel} · {enabledCount}/{rows.length} {translate("on")}
        </span>
        <span className="flex items-center gap-1">
          <button
            type="button"
            disabled={busy}
            onClick={() => setAll(true)}
            className="rounded border border-border-subtle px-2 py-0.5 text-[10px] text-text-main hover:bg-surface-2 disabled:opacity-50"
          >
            {translate("All on")}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => setAll(false)}
            className="rounded border border-border-subtle px-2 py-0.5 text-[10px] text-text-main hover:bg-surface-2 disabled:opacity-50"
          >
            {translate("All off")}
          </button>
        </span>
      </div>

      <input
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={translate("Filter skills…")}
        className="w-full rounded border border-border-subtle bg-surface-2 px-2 py-1 text-[11px] text-text-main placeholder:text-text-muted/60 focus:border-primary focus:outline-none"
      />

      <div className="max-h-56 overflow-auto">
        {filtered.length === 0 ? (
          <p className="px-1 py-2 text-[11px] text-text-muted">{translate("No skills match.")}</p>
        ) : (
          filtered.map((r) => (
            <label
              key={r.id}
              className="flex cursor-pointer items-center gap-2 rounded px-1 py-0.5 hover:bg-surface-2/50"
            >
              <input
                type="checkbox"
                checked={r.enabled !== false}
                disabled={busy}
                onChange={(e) => toggle(r.id, e.target.checked)}
                className="h-3 w-3 accent-[color:var(--color-primary)]"
              />
              <span className="min-w-0 flex-1 truncate text-[11px] text-text-main">{r.id}</span>
              {r.featured && (
                <span className="shrink-0 rounded bg-primary/15 px-1 text-[9px] font-semibold text-primary">
                  ★
                </span>
              )}
              <span className="shrink-0 text-[10px] text-text-muted">
                {(r.sizeChars / 1024).toFixed(1)}k
              </span>
            </label>
          ))
        )}
      </div>

      {msg && <p className="text-[10px] text-red-400">{msg}</p>}
    </div>
  );
}

function AgentSyncCard({ agents, agentState, openAgent, setOpenAgent }) {
  const { copied, copy } = useCopyToClipboard(2000);
  const [origin, setOrigin] = useState("");
  const [syncing, setSyncing] = useState(false);
  const [syncMsg, setSyncMsg] = useState("");

  useEffect(() => {
    queueMicrotask(() => setOrigin(window.location.origin));
  }, []);

  const indexPrompt = buildIndexPrompt(origin);

  const syncAll = useCallback(async () => {
    setSyncing(true);
    setSyncMsg("");
    try {
      const res = await fetch("/api/cli-tools/skill-sync", { method: "POST" });
      const d = await res.json().catch(() => ({}));
      setSyncMsg(
        res.ok
          ? d.summary || "All agents synced."
          : d.error || `Sync failed (HTTP ${res.status})`
      );
    } catch (e) {
      setSyncMsg(`Sync unavailable: ${e.message || e}`);
    } finally {
      setSyncing(false);
    }
  }, []);

  return (
    <Card
      title={translate("Sync to your agents")}
      subtitle={translate("One prompt points at the gateway; one button symlinks skills into every agent")}
      icon="sync"
      elev
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-2">
          <div className="text-xs text-text-muted">
            {translate("Paste this into any agent (OpenCode, Claude Code, Oh My Pi, Pi):")}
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
            <button
              onClick={syncAll}
              disabled={syncing}
              className="inline-flex items-center gap-1 rounded-md border border-border-subtle px-3 py-1.5 text-[12px] font-medium text-text-main transition-colors hover:bg-surface-2 disabled:opacity-50"
            >
              <span className="material-symbols-outlined text-[14px]">
                {syncing ? "autorenew" : "link"}
              </span>
              {syncing ? translate("Syncing…") : translate("Sync all agents")}
            </button>
          </div>
          {syncMsg && (
            <p className="text-xs text-text-muted">{syncMsg}</p>
          )}
        </div>

        <div className="flex flex-col gap-2 rounded-lg border border-border-subtle bg-surface p-3">
          <h4 className="text-[11px] font-semibold uppercase tracking-wider text-text-muted/70">
            {translate("Connected agents")}
          </h4>
          {agents.map((a) => {
            const live = agentState[a.id] || EMPTY_AGENT;
            const status = live.status || "guide";
            const nRoles = roleCount(live.roles);
            const isOpen = openAgent === a.id;
            const roles = Array.isArray(live.roles)
              ? live.roles
              : Array.isArray(live.roles?.roles)
                ? live.roles.roles
                : [];
            const defaultAgent = live.roles?.defaultAgent || null;
            const statusStyle =
              status === "connected"
                ? "bg-emerald-500/15 text-emerald-400"
                : status === "not-installed"
                  ? "bg-amber-500/15 text-amber-400"
                  : "bg-sky-500/15 text-sky-400";
            const statusLabel =
              status === "connected"
                ? translate("Connected")
                : status === "not-installed"
                  ? translate("Not installed")
                  : translate("Guide");

            return (
              <div key={a.id} className="rounded-md border border-border-subtle/60 bg-surface-2/20">
                <button
                  type="button"
                  onClick={() => setOpenAgent(isOpen ? null : a.id)}
                  className="flex w-full items-center gap-2 px-2 py-1.5 text-left"
                >
                  <span
                    className={cn(
                      "h-2 w-2 shrink-0 rounded-full",
                      status === "connected" ? "bg-emerald-500" : status === "not-installed" ? "bg-amber-500" : "bg-sky-500"
                    )}
                  />
                  <span className="truncate text-sm text-text-main">{a.name}</span>
                  <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold", statusStyle)}>
                    {statusLabel}
                  </span>
                  {nRoles > 0 && (
                    <span className="shrink-0 rounded-full bg-surface px-2 py-0.5 text-[10px] text-text-muted">
                      {nRoles} {translate("roles")}
                    </span>
                  )}
                  <span className="ml-auto shrink-0 font-mono text-[11px] text-text-muted">{live.path || a.dir}</span>
                  <span className="material-symbols-outlined shrink-0 text-[16px] text-text-muted">
                    {isOpen ? "expand_less" : "expand_more"}
                  </span>
                </button>

                {isOpen && (
                  <div className="flex flex-col gap-2 border-t border-border-subtle px-2 py-2">
                    <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-text-muted">
                      <span className="rounded bg-surface px-2 py-0.5">{live.kind || a.kind}</span>
                      {live.model && (
                        <span className="rounded bg-surface px-2 py-0.5">
                          {translate("model")}: <span className="text-text-main">{String(live.model)}</span>
                        </span>
                      )}
                      {defaultAgent && (
                        <span className="rounded bg-surface px-2 py-0.5">
                          {translate("default")}: <span className="text-text-main">{defaultAgent}</span>
                        </span>
                      )}
                    </div>

                    {roles.length > 0 && (
                      <>
                        <div className="text-[10px] font-semibold uppercase tracking-wider text-text-muted/70">
                          {translate("Roles")}
                        </div>
                        <div className="flex flex-wrap gap-1">
                          {roles.slice(0, 40).map((role) => {
                            const rid = typeof role === "string" ? role : role.id;
                            const rlabel = typeof role === "string" ? role : role.label || role.id;
                            const rcmd = typeof role === "string" ? null : role.command;
                            return (
                              <span
                                key={rid}
                                title={rcmd || rlabel}
                                className="rounded-full bg-surface px-2 py-0.5 text-[10px] text-text-main"
                              >
                                {rlabel}
                              </span>
                            );
                          })}
                          {roles.length > 40 && (
                            <span className="rounded-full bg-surface px-2 py-0.5 text-[10px] text-text-muted">
                              +{roles.length - 40}
                            </span>
                          )}
                        </div>
                      </>
                    )}

                    <AgentSkillToggles agentId={a.id} agentLabel={a.name} />

                    <Link
                      href={`/dashboard/skills-router/agents/${a.id}`}
                      className="inline-flex w-fit items-center gap-1 rounded border border-primary/40 bg-primary/10 px-2 py-1 text-[11px] font-semibold text-primary hover:bg-primary/20"
                    >
                      <span className="material-symbols-outlined text-[14px]">tune</span>
                      {translate("Manage skills for this agent")}
                    </Link>
                  </div>
                )}
              </div>
            );
          })}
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
  const [openAgent, setOpenAgent] = useState(null);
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

  // Library search: 1269 rows is too many to scan by eye, so the grid filters by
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
  const connectedCount = agents.filter((a) => (agentState[a.id]?.status || "guide") === "connected").length;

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
                  <span className="font-mono text-[10px] text-text-muted">{rec.skills.length} {translate("skills")}</span>
                </div>
                <p className="mt-1 text-[11px] text-text-muted">{rec.blurb}</p>
                <div className="mt-2 flex flex-wrap gap-1">
                  {rec.skills.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setSelected(s.id)}
                      className="rounded border border-border-subtle px-2 py-0.5 text-[10px] font-medium text-text-main hover:bg-surface-2"
                    >
                      {s.name}
                    </button>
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
          { label: "ACTIVE AGENTS", value: connectedCount, delta: `${agents.length} targets`, color: "text-emerald-500" },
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

      <AgentSyncCard
        agents={agents}
        agentState={agentState}
        openAgent={openAgent}
        setOpenAgent={setOpenAgent}
      />

      <Card
        title="Skill Library"
        subtitle="Click a skill to read its full text — never inlined into your agent"
        icon="account_tree"
        elev
      >
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border-subtle bg-surface-2/30 px-3 py-2">
            <div className="flex flex-col gap-1">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-text-muted/70">AI</span>
              <span className="text-xs text-text-muted">AI Library organises your skills with a provider you choose.</span>
            </div>
            <Link
              href="/dashboard/skills-router/tidy"
              className="inline-flex shrink-0 items-center gap-1 rounded border border-primary/40 bg-primary/10 px-3 py-1.5 text-[12px] font-semibold text-primary hover:bg-primary/20"
            >
              <span className="material-symbols-outlined text-[14px]">auto_awesome</span>
              Open AI Library
            </Link>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              value={libQuery}
              onChange={(e) => setLibQuery(e.target.value)}
              placeholder={translate("Search 1269 skills by name or description…")}
              className="min-w-0 flex-1 rounded border border-border-subtle bg-surface px-2 py-1 text-[12px] text-text-main placeholder:text-text-muted/60 focus:border-primary focus:outline-none sm:max-w-sm"
            />
            <span className="font-mono text-[11px] text-text-muted">
              {libRows.length.toLocaleString("en-US")} {translate("shown")}
            </span>
          </div>

          {/* The library scrolls inside its own box: 1269 skills would otherwise push
              the preview panel a screen and a half down the page. */}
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