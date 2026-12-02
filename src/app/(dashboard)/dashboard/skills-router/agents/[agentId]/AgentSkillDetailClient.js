"use client";

// Per-agent skill detail page.
//
// One page per agent (OpenCode, Claude Code, Oh My Pi, Pi, Hermes) that answers
// "what does THIS agent actually get?" — the slice control that keeps 1269 skills
// from flooding every agent.
//
// Three things live here:
//   1. bulk actions — Import all / Enable all / Disable all, in one click
//   2. the Featured group — the 13 upstream repos, collapsed into a single block
//   3. combos — the 4 recommended ones plus any the user defines themselves; a
//      combo is a named set of skills applied to this agent in one click
//
// All state goes through /api/cli-tools/skill-toggle (per-skill and bulk) and
// /api/cli-tools/skill-combos (combo definitions), so a refresh keeps the slice.

import { useState, useEffect, useMemo, useCallback } from "react";
import Link from "next/link";
import { CardSkeleton } from "@/shared/components";

const AGENT_LABELS = {
  opencode: "OpenCode",
  claude: "Claude Code",
  omp: "Oh My Pi",
  pi: "Pi agent",
  hermes: "Hermes Agent",
};

export default function AgentSkillDetailClient({ agentId }) {
  const [rows, setRows] = useState([]);
  const [featured, setFeatured] = useState([]);
  const [recommendations, setRecommendations] = useState([]);
  const [combos, setCombos] = useState([]);
  const [disabled, setDisabled] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [q, setQ] = useState("");
  const [showFeatured, setShowFeatured] = useState(false);
  const [comboName, setComboName] = useState("");
  const [selected, setSelected] = useState(() => new Set());

  const label = AGENT_LABELS[agentId] || agentId;
  // The registry/toggle layer knows Claude Code as "claude"; the URL uses "claude-code".
  const apiAgent = agentId === "claude-code" ? "claude" : agentId;

  const load = useCallback(() => {
    // Defer the state writes out of the effect body: setState synchronously inside
    // useEffect cascades renders, so the first paint is left to the caller's tick.
    Promise.resolve().then(() => {
      setLoading(true);
      return Promise.all([
        fetch("/api/developer/skill-router?format=json").then((r) => (r.ok ? r.json() : { rows: [] })),
        fetch(`/api/cli-tools/skill-toggle?agent=${encodeURIComponent(apiAgent)}`).then((r) =>
          r.ok ? r.json() : { disabled: [] }
        ),
        fetch("/api/cli-tools/skill-combos").then((r) => (r.ok ? r.json() : { combos: [] })),
      ]);
    })
      .then(([cat, state, cb]) => {
        setRows(Array.isArray(cat.rows) ? cat.rows : []);
        setFeatured(Array.isArray(cat.featured) ? cat.featured : []);
        setRecommendations(Array.isArray(cat.recommendations) ? cat.recommendations : []);
        setDisabled(Array.isArray(state.disabled) ? state.disabled : []);
        setCombos(Array.isArray(cb.combos) ? cb.combos : []);
      })
      .catch((e) => setMsg(`Failed to load: ${e.message || e}`))
      .finally(() => setLoading(false));
  }, [apiAgent]);

  useEffect(() => {
    load();
  }, [load]);

  const disabledSet = useMemo(() => new Set(disabled), [disabled]);
  const enabledCount = rows.length - rows.filter((r) => disabledSet.has(r.id)).length;

  const setMany = async (ids, enabled, note) => {
    if (ids.length === 0) return;
    setBusy(true);
    setMsg("");
    try {
      const res = await fetch("/api/cli-tools/skill-toggle", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ agentId: apiAgent, skillIds: ids, enabled }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setDisabled((prev) => {
        const next = new Set(prev);
        for (const id of ids) {
          if (enabled) next.delete(id);
          else next.add(id);
        }
        return [...next];
      });
      setMsg(note || `${enabled ? "Enabled" : "Disabled"} ${ids.length} skills`);
      setSelected(new Set());
    } catch (e) {
      setMsg(`Failed: ${e.message || e}`);
    } finally {
      setBusy(false);
    }
  };

  const doImportAll = async () => {
    setBusy(true);
    setMsg("Importing all featured repos…");
    try {
      const res = await fetch("/api/cli-tools/skill-import?repo=all");
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || `HTTP ${res.status}`);
      const failed = (d.results || []).filter((r) => !r.ok);
      setMsg(`Imported ${d.imported}/${d.total} repos${failed.length ? ` — failed: ${failed.map((f) => f.repo).join(", ")}` : ""}`);
      load();
    } catch (e) {
      setMsg(`Import failed: ${e.message || e}`);
    } finally {
      setBusy(false);
    }
  };

  const toggleOne = (id) => {
    const next = !disabledSet.has(id);
    setMany([id], next);
  };

  const applyCombo = (skillIds, name) => setMany(skillIds, true, `Applied combo "${name}" — ${skillIds.length} skills enabled`);

  const saveCombo = async () => {
    const name = comboName.trim();
    if (!name) return;
    if (selected.size === 0) {
      setMsg("Select at least one skill to save as a combo");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/cli-tools/skill-combos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, skillIds: [...selected] }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || `HTTP ${res.status}`);
      setCombos((prev) => [...prev.filter((c) => c.name !== name), d.combo]);
      setMsg(`Saved combo "${name}" (${selected.size} skills)`);
      setComboName("");
      setSelected(new Set());
    } catch (e) {
      setMsg(`Failed: ${e.message || e}`);
    } finally {
      setBusy(false);
    }
  };

  const removeCombo = async (name) => {
    setBusy(true);
    try {
      const res = await fetch(`/api/cli-tools/skill-combos?combo=${encodeURIComponent(name)}`, {
        method: "DELETE",
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setCombos((prev) => prev.filter((c) => c.name !== name));
      setMsg(`Deleted combo "${name}"`);
    } catch (e) {
      setMsg(`Failed: ${e.message || e}`);
    } finally {
      setBusy(false);
    }
  };

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (!needle) return rows;
    return rows.filter(
      (r) =>
        r.id.toLowerCase().includes(needle) ||
        (r.name || "").toLowerCase().includes(needle) ||
        (r.description || "").toLowerCase().includes(needle)
    );
  }, [rows, q]);

  const toggleSelected = () => {
    if (selected.size === 0) return;
    // If every selected skill is currently enabled, the action is "disable".
    const allEnabled = [...selected].every((id) => !disabledSet.has(id));
    setMany([...selected], !allEnabled, `${allEnabled ? "Disabled" : "Enabled"} ${selected.size} selected`);
  };

  if (loading) {
    return (
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-4 px-1 sm:px-0">
        <CardSkeleton />
        <CardSkeleton />
      </div>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-4 px-1 sm:px-0">
      <Link
        href="/dashboard/skills-router"
        className="inline-flex w-fit items-center gap-1 text-sm text-text-muted hover:text-primary"
      >
        <span className="material-symbols-outlined text-[18px]">arrow_back</span>
        Back to Skill Router
      </Link>

      <div className="flex flex-col gap-1">
        <h1 className="text-xl font-semibold text-text-main sm:text-2xl">{label}</h1>
        <p className="text-sm text-text-muted">
          {enabledCount} of {rows.length} skills enabled for this agent.
        </p>
      </div>

      {/* Bulk actions */}
      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border-subtle bg-surface-2/30 p-3">
        <button
          type="button"
          disabled={busy}
          onClick={doImportAll}
          className="rounded border border-primary/40 bg-primary/10 px-3 py-1 text-[11px] font-semibold text-primary hover:bg-primary/20 disabled:opacity-50"
        >
          Import all
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => setMany(rows.map((r) => r.id), true, `Enabled all ${rows.length} skills`)}
          className="rounded border border-border-subtle px-3 py-1 text-[11px] font-medium text-text-main hover:bg-surface-2 disabled:opacity-50"
        >
          Enable all
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => setMany(rows.map((r) => r.id), false, `Disabled all ${rows.length} skills`)}
          className="rounded border border-border-subtle px-3 py-1 text-[11px] font-medium text-text-main hover:bg-surface-2 disabled:opacity-50"
        >
          Disable all
        </button>
        {selected.size > 0 && (
          <button
            type="button"
            disabled={busy}
            onClick={toggleSelected}
            className="rounded border border-sky-500/40 bg-sky-500/10 px-3 py-1 text-[11px] font-semibold text-sky-400 hover:bg-sky-500/20 disabled:opacity-50"
          >
            {disabledSet.size > 0 && [...selected].every((id) => !disabledSet.has(id)) ? "Disable" : "Enable"} selected ({selected.size})
          </button>
        )}
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search skills…"
          className="ml-auto min-w-0 flex-1 rounded border border-border-subtle bg-surface px-2 py-1 text-[11px] text-text-main placeholder:text-text-muted/60 focus:border-primary focus:outline-none sm:max-w-xs"
        />
        {msg && <span className="text-[11px] text-text-muted">{msg}</span>}
      </div>

      {/* Combos: recommended + user-defined */}
      <div className="rounded-lg border border-border-subtle bg-surface-2/30 p-3">
        <div className="mb-2 flex items-center gap-2">
          <span className="material-symbols-outlined text-[16px] text-primary">extension</span>
          <h2 className="text-sm font-semibold text-text-main">Skill combos</h2>
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {recommendations.map((rec) => {
            const ids = rec.skills.map((s) => s.id);
            const on = ids.filter((id) => !disabledSet.has(id)).length;
            return (
              <div key={rec.id} className="rounded border border-border-subtle bg-surface/40 p-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12px] font-semibold text-text-main">{rec.title}</span>
                  <span className="font-mono text-[10px] text-text-muted">
                    {on}/{ids.length}
                  </span>
                </div>
                <p className="mt-0.5 text-[10px] text-text-muted">{rec.blurb}</p>
                <button
                  type="button"
                  disabled={busy || ids.length === 0}
                  onClick={() => applyCombo(ids, rec.title)}
                  className="mt-1 rounded border border-primary/40 bg-primary/10 px-2 py-0.5 text-[10px] font-semibold text-primary hover:bg-primary/20 disabled:opacity-50"
                >
                  Apply to {label}
                </button>
              </div>
            );
          })}
          {combos.map((c) => (
            <div key={c.id} className="rounded border border-border-subtle bg-surface/40 p-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] font-semibold text-text-main">{c.name}</span>
                <span className="font-mono text-[10px] text-text-muted">{c.skillIds.length}</span>
              </div>
              <div className="mt-1 flex items-center gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => applyCombo(c.skillIds, c.name)}
                  className="rounded border border-primary/40 bg-primary/10 px-2 py-0.5 text-[10px] font-semibold text-primary hover:bg-primary/20 disabled:opacity-50"
                >
                  Apply
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => removeCombo(c.name)}
                  className="rounded border border-border-subtle px-2 py-0.5 text-[10px] text-text-muted hover:bg-surface-2 disabled:opacity-50"
                >
                  Delete
                </button>
              </div>
            </div>
          ))}
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <input
            value={comboName}
            onChange={(e) => setComboName(e.target.value)}
            placeholder="New combo name"
            className="min-w-0 flex-1 rounded border border-border-subtle bg-surface px-2 py-1 text-[11px] text-text-main placeholder:text-text-muted/60 focus:border-primary focus:outline-none sm:max-w-xs"
          />
          <button
            type="button"
            disabled={busy || !comboName.trim() || selected.size === 0}
            onClick={saveCombo}
            className="rounded border border-border-subtle px-3 py-1 text-[11px] font-medium text-text-main hover:bg-surface-2 disabled:opacity-50"
          >
            Save selected ({selected.size}) as combo
          </button>
        </div>
      </div>

      {/* Featured repos as one group */}
      {featured.length > 0 && (
        <div className="rounded-lg border border-border-subtle bg-surface-2/30">
          <button
            type="button"
            onClick={() => setShowFeatured((v) => !v)}
            className="flex w-full items-center justify-between gap-2 p-3 text-left"
          >
            <span className="flex items-center gap-2">
              <span className="material-symbols-outlined text-[16px] text-primary">rocket_launch</span>
              <span className="text-sm font-semibold text-text-main">Featured repos ({featured.length})</span>
            </span>
            <span className="material-symbols-outlined text-[18px] text-text-muted">
              {showFeatured ? "expand_less" : "expand_more"}
            </span>
          </button>
          {showFeatured && (
            <div className="grid grid-cols-1 gap-2 border-t border-border-subtle p-3 sm:grid-cols-2">
              {featured.map((f) => (
                <a
                  key={f.id}
                  href={f.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex flex-col gap-0.5 rounded border border-border-subtle bg-surface/40 p-2 hover:border-primary/50"
                >
                  <span className="flex items-center justify-between gap-2">
                    <span className="text-[12px] font-semibold text-text-main">{f.name}</span>
                    <span className="material-symbols-outlined text-[14px] text-primary">open_in_new</span>
                  </span>
                  <span className="font-mono text-[10px] text-text-muted">{f.repo}</span>
                </a>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Skill list */}
      <div className="flex flex-col gap-1">
        {filtered.map((r) => {
          const on = !disabledSet.has(r.id);
          return (
            <div
              key={r.id}
              className="flex items-start gap-2 rounded border border-border-subtle bg-surface/30 px-2 py-1.5"
            >
              <input
                type="checkbox"
                checked={selected.has(r.id)}
                onChange={(e) => {
                  const next = new Set(selected);
                  if (e.target.checked) next.add(r.id);
                  else next.delete(r.id);
                  setSelected(next);
                }}
                className="mt-0.5 accent-primary"
              />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="truncate text-[12px] font-medium text-text-main">{r.name || r.id}</span>
                  {r.featured && (
                    <span className="rounded bg-primary/15 px-1 text-[9px] font-semibold uppercase text-primary">
                      featured
                    </span>
                  )}
                  <span className="font-mono text-[10px] text-text-muted">{r.cat}</span>
                </div>
                <p className="truncate text-[10px] text-text-muted">{r.description}</p>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => toggleOne(r.id)}
                className={`shrink-0 rounded px-2 py-0.5 text-[10px] font-semibold disabled:opacity-50 ${
                  on
                    ? "border border-emerald-500/40 bg-emerald-500/10 text-emerald-400"
                    : "border border-border-subtle text-text-muted"
                }`}
              >
                {on ? "On" : "Off"}
              </button>
            </div>
          );
        })}
        {filtered.length === 0 && <p className="text-sm text-text-muted">No skills match.</p>}
      </div>
    </div>
  );
}