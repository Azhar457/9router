"use client";

// "Tidy with AI" — ask a provider the user already has to organise the skill
// library. This mirrors the /dashboard/developer concept but for skills: the
// catalog is token-saved (compressed + cached) before it leaves the browser,
// so a 1269-skill library costs a fraction of raw.
//
// Tasks:
//   dedupe     — find near-duplicate skills that overlap in description
//   categorise — assign every skill a category from a fixed set
//   combos     — suggest 3-5 named skill combos for a goal
//   prune      — list skills that look unused / too large / low-value
//
// Output is a strict JSON array; each entry is "Apply"-able in one click.

import { useState, useEffect, useMemo } from "react";
import { ModelPicker } from "@/shared/components";

const TASKS = [
  { id: "dedupe", label: "Find duplicates" },
  { id: "categorise", label: "Categorise all" },
  { id: "combos", label: "Suggest combos" },
  { id: "prune", label: "Prune unused" },
];

function normalizeV1Model(model) {
  const rawId = typeof model === "string" ? model : model?.id || "";
  if (!rawId) return null;
  if (model?.kind && model.kind !== "llm") return null;
  if (/\/(search|fetch)$/.test(rawId)) return null;
  const ownedBy = (typeof model === "object" && model?.owned_by) || rawId.split("/")[0] || "unknown";
  const shortName = rawId.includes("/") ? rawId.slice(rawId.indexOf("/") + 1) : rawId;
  return {
    id: rawId,
    requestModel: rawId,
    name: shortName,
    providerId: ownedBy,
    providerName: ownedBy,
    connections: Math.max(0, Number(model?.connections) || 0),
  };
}

export default function SkillLibraryTidy({ catalog }) {
  const [providerGroups, setProviderGroups] = useState([]);
  const [selectedModels, setSelectedModels] = useState([]);
  const [task, setTask] = useState("dedupe");
  const [scope, setScope] = useState("all"); // "all" | "global" | agentId
  const [results, setResults] = useState(null);
  const [raw, setRaw] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    let cancelled = false;
    fetch("/v1/models", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : { data: [] }))
      .then((payload) => {
        if (cancelled) return;
        const seen = new Set();
        const groups = new Map();
        for (const raw of Array.isArray(payload?.data) ? payload.data : []) {
          const model = normalizeV1Model(raw);
          if (!model || seen.has(model.id)) continue;
          seen.add(model.id);
          if (!groups.has(model.providerId)) {
            groups.set(model.providerId, {
              providerId: model.providerId,
              providerName: model.providerName,
              models: [],
            });
          }
          groups.get(model.providerId).models.push(model);
        }
        const normalized = Array.from(groups.values())
          .map((g) => ({ ...g, models: g.models.sort((a, b) => a.name.localeCompare(b.name)) }))
          .sort((a, b) => a.providerName.localeCompare(b.providerName));
        setProviderGroups(normalized);
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);

  const modelById = useMemo(() => {
    const m = new Map();
    for (const g of providerGroups) for (const mod of g.models) m.set(mod.id, mod);
    return m;
  }, [providerGroups]);

  const run = async () => {
    if (selectedModels.length === 0) {
      setErr("Pick a model first");
      return;
    }
    const model = modelById.get(selectedModels[0]);
    setBusy(true);
    setErr("");
    setRaw("");
    setResults(null);

    // Token-saver: send only the compressed catalog, not the full text. We send
    // id + name + description only (front-matter fields are already in the row),
    // never the SKILL.md body — that body is the expensive part.
    const slim = catalog.map((r) => ({
      id: r.id,
      name: r.name,
      desc: (r.description || "").slice(0, 160),
      kb: Math.round((r.sizeChars || 0) / 1024),
    }));

    const system =
      "You are a skill-library librarian. Given a list of skills and a task, " +
      "return STRICT JSON: a single array of objects. Each object must have " +
      '"type" (one of: dedupe|category|combo|prune), and fields appropriate ' +
      "to that type. No prose, no markdown fences, no comments.";

    const byTask = {
      dedupe:
        'Find near-duplicate skills (same name, overlapping description, or same repo). Return: [{"type":"dedupe","a":"<id>","b":"<id>","reason":"short reason"}]',
      categorise:
        'Assign each skill exactly one category from this list: design, workflow, research, video-audio, web, coding, security, productivity, meta. Return: [{"type":"category","id":"<id>","category":"<one>"}]',
      combos:
        'Suggest 3-5 named combos of skills that belong together for a real user goal. Return: [{"type":"combo","name":"<slug>","title":"<label>","skills":["<id>",...]}]',
      prune:
        'Flag skills that look low-value, too large, or redundant. Return: [{"type":"prune","id":"<id>","reason":"short reason"}]',
    };

    const query =
      `Task: ${task}. Catalog (${slim.length} skills):\n` +
      JSON.stringify(slim, null, 0) +
      `\n${byTask[task]}`;

    try {
      const res = await fetch("/api/developer/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: model.requestModel,
          messages: [
            { role: "system", content: system },
            { role: "user", content: query },
          ],
          stream: false,
          temperature: 0.2,
          max_tokens: 2048,
        }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.error?.message || d.error || `HTTP ${res.status}`);
      }
      const d = await res.json();
      const text =
        (d.choices?.[0]?.message?.content || "") + "\n" + (d.choices?.[0]?.text || "");
      setRaw(text);
      // Parse JSON out of the response (it may have fences despite instructions).
      const m = text.match(/\[[\s\S]*\]/);
      if (m) {
        try {
          setResults(JSON.parse(m[0]));
        } catch {
          setResults(null);
        }
      }
    } catch (e) {
      setErr(e.message || String(e));
    } finally {
      setBusy(false);
    }
  };

  const applyDedupe = async (a, b) => {
    const body = scope === "global"
      ? { skillIds: [b], enabled: false }
      : { agentId: scope, skillIds: [b], enabled: false };
    const url = scope === "global" ? "/api/cli-tools/skill-toggle-global" : "/api/cli-tools/skill-toggle";
    await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    setResults((prev) => prev.filter((r) => !(r.a === a && r.b === b)));
  };

  const applyPrune = async (id) => {
    const body = scope === "global"
      ? { skillId: id, enabled: false }
      : { agentId: scope, skillId: id, enabled: false };
    const url = scope === "global" ? "/api/cli-tools/skill-toggle-global" : "/api/cli-tools/skill-toggle";
    await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    setResults((prev) => prev.filter((r) => r.id !== id));
  };

  const saveCombo = async (combo) => {
    await fetch("/api/cli-tools/skill-combos", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: combo.name, skillIds: combo.skills }),
    });
    setResults((prev) => prev.filter((r) => r.name !== combo.name));
  };

  const filtered = results?.filter((r) => r.type === task) || [];

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-border-subtle bg-surface-2/30 p-3">
      <div className="flex items-center gap-2">
        <span className="material-symbols-outlined text-[18px] text-primary">auto_awesome</span>
        <div>
          <h2 className="text-sm font-semibold text-text-main">Tidy with AI</h2>
          <p className="text-[11px] text-text-muted">
            Ask a provider to organise {catalog.length} skills — token-saved, no full SKILL.md sent.
          </p>
        </div>
      </div>

      <div className="min-w-0 flex-1">
        <ModelPicker
          groups={providerGroups}
          selected={selectedModels}
          onToggle={(id) =>
            setSelectedModels((prev) =>
              prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
            )
          }
          onClear={() => setSelectedModels([])}
          placeholder="Pick a model to tidy with…"
        />
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {TASKS.map((t) => (
          <button
            key={t.id}
            type="button"
            disabled={busy}
            onClick={() => setTask(t.id)}
            className={`rounded border px-2 py-0.5 text-[11px] font-medium disabled:opacity-50 ${
              task === t.id
                ? "border-primary/50 bg-primary/15 text-primary"
                : "border-border-subtle text-text-main hover:bg-surface-2"
            }`}
          >
            {t.label}
          </button>
        ))}
        <select
          value={scope}
          onChange={(e) => setScope(e.target.value)}
          disabled={busy}
          className="ml-auto rounded border border-border-subtle bg-surface px-1.5 py-0.5 text-[11px] text-text-main disabled:opacity-50"
        >
          <option value="all">All agents</option>
          <option value="global">Global (root)</option>
          <option value="opencode">OpenCode</option>
          <option value="claude">Claude Code</option>
          <option value="omp">Oh My Pi</option>
          <option value="pi">Pi agent</option>
          <option value="hermes">Hermes</option>
        </select>
        <button
          type="button"
          disabled={busy || selectedModels.length === 0}
          onClick={run}
          className="rounded border border-primary/40 bg-primary/10 px-3 py-0.5 text-[11px] font-semibold text-primary hover:bg-primary/20 disabled:opacity-50"
        >
          {busy ? "Running…" : "Run"}
        </button>
      </div>

      {err && <p className="text-[11px] text-red-400">{err}</p>}

      {busy && <p className="text-[11px] text-text-muted">Asking {modelById.get(selectedModels[0])?.name || "provider"}…</p>}

      {results !== null && !busy && (
        <div className="max-h-64 overflow-y-auto rounded border border-border-subtle bg-surface/40 p-2">
          {filtered.length === 0 ? (
            <p className="text-[11px] text-text-muted">No entries for this task yet.</p>
          ) : (
            <div className="flex flex-col gap-1">
              {filtered.map((r, i) => (
                <div key={i} className="flex items-start justify-between gap-2 rounded bg-surface/30 px-2 py-1">
                  <div className="min-w-0">
                    {r.type === "dedupe" && (
                      <span className="text-[12px] text-text-main">
                        <b>{r.a}</b> ≈ <b>{r.b}</b>
                        {r.reason && <span className="text-text-muted"> — {r.reason}</span>}
                      </span>
                    )}
                    {r.type === "category" && (
                      <span className="text-[12px] text-text-main">
                        <b>{r.id}</b> → <span className="text-primary">{r.category}</span>
                      </span>
                    )}
                    {r.type === "combo" && (
                      <div>
                        <span className="text-[12px] font-semibold text-text-main">{r.title || r.name}</span>
                        <div className="text-[10px] text-text-muted">{r.skills?.join(", ")}</div>
                      </div>
                    )}
                    {r.type === "prune" && (
                      <span className="text-[12px] text-text-main">
                        <b>{r.id}</b>
                        {r.reason && <span className="text-text-muted"> — {r.reason}</span>}
                      </span>
                    )}
                  </div>
                  <div className="shrink-0">
                    {r.type === "dedupe" && (
                      <button
                        type="button"
                        onClick={() => applyDedupe(r.a, r.b)}
                        className="rounded border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[10px] font-medium text-amber-400 hover:bg-amber-500/20"
                      >
                        Disable {r.b}
                      </button>
                    )}
                    {r.type === "prune" && (
                      <button
                        type="button"
                        onClick={() => applyPrune(r.id)}
                        className="rounded border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[10px] font-medium text-amber-400 hover:bg-amber-500/20"
                      >
                        Disable
                      </button>
                    )}
                    {r.type === "combo" && (
                      <button
                        type="button"
                        onClick={() => saveCombo(r)}
                        className="rounded border border-primary/40 bg-primary/10 px-2 py-0.5 text-[10px] font-medium text-primary hover:bg-primary/20"
                      >
                        Save combo
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {raw && (
        <details className="text-[11px] text-text-muted">
          <summary className="cursor-pointer">Raw response</summary>
          <pre className="mt-1 max-h-40 overflow-auto rounded bg-surface px-2 py-1 font-mono text-[10px] text-text-main">
            {raw}
          </pre>
        </details>
      )}
    </div>
  );
}