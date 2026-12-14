"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ModelPicker } from "@/shared/components";
import { useSessions } from "./ai-library/hooks/useSessions.js";
import { useChatStream } from "./ai-library/hooks/useChatStream.js";
import MessageBubble from "./ai-library/components/MessageBubble.js";

const SUGGESTIONS = [
  {
    taskId: "dedupe",
    label: "Deduplicate",
    sub: "Find near-duplicate skills",
    template: "Find near-duplicate skills in my library and list the pairs I should dedupe.",
  },
  {
    taskId: "categorise",
    label: "Categorise all",
    sub: "Assign every skill a category",
    template: "Categorise every skill in my library into the fixed category set.",
  },
  {
    taskId: "combos",
    label: "Suggest combos",
    sub: "3-5 skill combos for a real goal",
    template: "Suggest 3-5 skill combos for real user goals.",
  },
  {
    taskId: "prune",
    label: "Prune unused",
    sub: "Flag low-value or oversized skills",
    template: "Flag low-value, oversized, or redundant skills I can prune from my library.",
  },
  {
    taskId: "auto",
    label: "Install from GitHub",
    sub: "Give a repo URL to install its skills",
    template:
      "Install the skills from this GitHub repo: https://github.com/obra/superpowers — check the README first, then propose the install.",
  },
];

const SCOPES = ["all", "global", "opencode", "claude", "omp", "pi", "hermes"];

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
    // Publish of the real model ceiling (same number the Providers tab shows);
    // run() sends this as max_tokens instead of a hard-coded guess.
    maxOutput:
      Number(model?.max_completion_tokens) ||
      Number(model?.capabilities?.maxOutput) ||
      Number(model?.limit?.output) ||
      0,
  };
}

export default function SkillLibraryTidy({ catalog, onRefresh }) {
  const { sessions, activeId, messages, setMessages, switchSession, newChat, deleteSession, updateMessages } =
    useSessions();

  // Session switches must not stream into the previous conversation's bubble.
  useEffect(() => {
    setActiveMsgId("");
  }, [activeId]);
  const [showSessions, setShowSessions] = useState(false);
  const [prompt, setPrompt] = useState("");
  const [task, setTask] = useState("dedupe");
  const [scope, setScope] = useState("all");
  const [selectedModels, setSelectedModels] = useState([]);
  const [providerGroups, setProviderGroups] = useState([]);
  const textareaRef = useRef(null);
  const [activeMsgId, setActiveMsgId] = useState("");
  const activeMsgIdRef = useRef("");

  const modelById = useMemo(() => {
    const m = new Map();
    for (const g of providerGroups) for (const mod of g.models) m.set(mod.id, mod);
    return m;
  }, [providerGroups]);

  // `addStep` accepts either `addStep(step)` (the streaming hook, bound to the
  // active assistant message) or `addStep(msgId, step)` (mutations keyed to a
  // specific message). The ref keeps writes scoped to the live turn even when
  // the id prop lags a render behind.
  const addStep = useCallback(
    (msgIdOrStep, maybeStep) => {
      const msgId = typeof msgIdOrStep === "string" ? msgIdOrStep : activeMsgIdRef.current;
      const step = typeof msgIdOrStep === "string" ? maybeStep : msgIdOrStep;
      if (!msgId || !step) return;
      updateMessages((prev) =>
        prev.map((m) =>
          m.id === msgId ? { ...m, steps: [...(m.steps || []), { at: Date.now(), ...step }] } : m
        )
      );
    },
    [updateMessages]
  );

  const patchStep = useCallback(
    (msgIdOrPatch, maybePatch) => {
      const msgId = typeof msgIdOrPatch === "string" ? msgIdOrPatch : activeMsgIdRef.current;
      const patch = typeof msgIdOrPatch === "string" ? maybePatch : msgIdOrPatch;
      if (!msgId || !patch) return;
      updateMessages((prev) =>
        prev.map((m) => {
          if (m.id !== msgId) return m;
          const steps = [...(m.steps || [])];
          for (let i = steps.length - 1; i >= 0; i -= 1) {
            if (steps[i].kind === patch.kind) {
              steps[i] = { ...steps[i], ...patch };
              break;
            }
          }
          return { ...m, steps };
        })
      );
    },
    [updateMessages]
  );

  const patchMessage = useCallback(
    (idOrPatch, maybePatch) => {
      const id = typeof idOrPatch === "string" ? idOrPatch : activeMsgIdRef.current;
      const patch = typeof idOrPatch === "string" ? maybePatch : idOrPatch;
      if (!id || !patch) return;
      updateMessages((prev) => prev.map((m) => (m.id === id ? { ...m, ...patch } : m)));
    },
    [updateMessages]
  );

  // NOTE: useChatStream needs stable addStep/patchStep/patchMessage refs; the
  // setters above are stable, but the closures must not change identity per
  // render — they don't (useCallback with [] deps), so the hook's `run` is stable.
  const { run, busy, abort } = useChatStream({
    catalog,
    model: modelById.get(selectedModels[0]),
    addStep,
    patchStep,
    patchMessage,
    msgId: activeMsgId,
  });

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
    return () => {
      cancelled = true;
    };
  }, []);

  const autoResize = () => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  };

  const canSend = selectedModels.length > 0 && prompt.trim().length > 0;
  // Inline hint shown when the composer is ready but no model is picked.
  const pickerHint = selectedModels.length === 0 ? (
    <span className="text-[10px] text-amber-400">Pick a model to send</span>
  ) : null;

  const runTurn = useCallback(
    async ({ goalOverride, taskId } = {}) => {
      const model = modelById.get(selectedModels[0]);
      if (!model) {
        updateMessages((prev) => [
          ...prev,
          { id: `a${Date.now()}`, role: "assistant", text: "Pick a model first.", error: true },
        ]);
        return;
      }
      const goal = (goalOverride ?? prompt ?? "").trim();
      // Composer resets immediately; the sent text lives in the user bubble.
      setPrompt("");
      if (textareaRef.current) textareaRef.current.style.height = "auto";
      const userId = `u${Date.now()}`;
      const botId = `a${Date.now()}`;
      setActiveMsgId(botId);
      activeMsgIdRef.current = botId;
      updateMessages((prev) => [
        ...prev,
        ...(goal ? [{ id: userId, role: "user", text: goal }] : []),
        { id: botId, role: "assistant", taskId: taskId || task, pending: true, startedAt: Date.now() },
      ]);
      const res = await run({ taskId: taskId || task, goal, comboSkills: [], messageId: botId });
      // Ensure the final transcript (raw/results) is on the message even if a
      // stale closure skipped the hook's own patch; idempotent.
      if (res) {
        patchMessage(botId, {
          pending: false,
          phase: undefined,
          raw: res.raw,
          results: res.results?.length ? res.results : null,
          text: res.message || (res.results?.length ? "" : res.raw),
        });
      }
      // Stream done; the assistant message keeps its id for its results/steps.
      activeMsgIdRef.current = "";
      setActiveMsgId("");
    },
    [modelById, prompt, run, selectedModels, task]
  );

  const handleNewChat = () => {
    setActiveMsgId("");
    newChat();
  };

  const handleDeleteSession = (id) => {
    setActiveMsgId("");
    deleteSession(id);
  };

  const handleSwitch = (id) => {
    setActiveMsgId("");
    switchSession(id);
  };

  const sendTemplate = (s) => {
    setPrompt(s.template);
    setTask(s.taskId);
    runTurn({ goalOverride: s.template, taskId: s.taskId });
  };

  // ---- Mutations (each keeps a visible status in the transcript) ----
  const patchItem = (msgId, match, patch) =>
    updateMessages((prev) =>
      prev.map((m) =>
        m.id === msgId ? { ...m, results: (m.results || []).map((r) => (match(r) ? { ...r, ...patch } : r)) } : m
      )
    );

  const addStepTo = useCallback(
    (msgId, step) => addStep(msgId, step),
    [addStep]
  );

  const apply = useCallback(
    async (action, msgId, value) => {
      if (action === "prune-all" && Array.isArray(value)) {
        for (const id of value) await apply("prune-delete", msgId, id);
        return;
      }
      const match = (r) =>
        (action.startsWith("dedupe") && r.b === value) || (action.startsWith("prune") && r.id === value);
      patchItem(msgId, match, { status: "running" });
      const mode = action.endsWith("delete") ? "delete" : "disable";
      addStepTo(msgId, {
        kind: "call",
        label: mode === "delete" ? "skill-delete" : "skill-toggle",
        detail: value,
        status: "running",
      });
      try {
        let url;
        let body;
        if (mode === "delete") {
          url = "/api/cli-tools/skill-delete";
          body = { ids: [value] };
        } else if (scope === "global") {
          url = "/api/cli-tools/skill-toggle-global";
          body = { skillIds: [value], enabled: false };
        } else {
          url = "/api/cli-tools/skill-toggle";
          body = { agentId: scope, skillIds: [value], enabled: false };
        }
        const res = await fetch(url, {
          method: mode === "delete" ? "DELETE" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
        const d = await res.json().catch(() => ({}));
        if (!res.ok || d.skipped?.length) {
          throw new Error(d.skipped?.[0]?.reason || d.error || `HTTP ${res.status}`);
        }
        patchItem(msgId, match, { status: "done", note: mode === "delete" ? "Deleted" : "Disabled" });
        addStepTo(msgId, { kind: "result", label: mode === "delete" ? "Deleted" : "Disabled", detail: value });
        if (mode === "delete") onRefresh?.();
      } catch (e) {
        addStepTo(msgId, { kind: "error", label: "Action failed", detail: e.message || String(e) });
        patchItem(msgId, match, { status: "error", note: e.message || String(e) });
      }
    },
    [onRefresh, scope]
  );

  const applyInstall = useCallback(
    async (msgId, repo) => {
      patchItem(msgId, (r) => r.type === "install" && r.repo === repo, { status: "running" });
      addStepTo(msgId, { kind: "call", label: "skill-import", detail: `github.com/${repo}`, status: "running" });
      try {
        const res = await fetch(`/api/cli-tools/skill-import?repo=${encodeURIComponent(repo)}`);
        const d = await res.json().catch(() => ({}));
        if (!res.ok || !d.ok) throw new Error(d.error || `HTTP ${res.status}`);
        const n = d.skillsImported || 0;
        patchItem(msgId, (r) => r.type === "install" && r.repo === repo, {
          status: "done",
          note: `Installed ${n} skill${n === 1 ? "" : "s"}`,
        });
        addStepTo(msgId, { kind: "result", label: `Installed ${n} skill${n === 1 ? "" : "s"}`, detail: repo });
        onRefresh?.();
      } catch (e) {
        addStepTo(msgId, { kind: "error", label: "Install failed", detail: e.message || String(e) });
        patchItem(msgId, (r) => r.type === "install" && r.repo === repo, {
          status: "error",
          note: e.message || String(e),
        });
      }
    },
    [onRefresh]
  );

  const applyCombo = useCallback(
    async (msgId, combo) => {
      patchItem(msgId, (r) => r.name === combo.name, { status: "running" });
      try {
        await fetch("/api/cli-tools/skill-combos", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: combo.name, skillIds: combo.skills }),
        });
        patchItem(msgId, (r) => r.name === combo.name, { status: "done", note: "Saved" });
      } catch (e) {
        patchItem(msgId, (r) => r.name === combo.name, { status: "error", note: e.message || String(e) });
      }
    },
    []
  );

  const applyToggle = useCallback(
    async (msgId, v) => {
      if (!v || !v.id) return;
      patchItem(msgId, (r) => r.id === v.id, { status: "running" });
      addStepTo(msgId, {
        kind: "call",
        label: v.enabled ? "skill-toggle (enable)" : "skill-toggle (disable)",
        detail: `${v.id} · scope=${v.scope || scope}`,
        status: "running",
      });
      try {
        const res = await fetch(
          v.scope === "global" ? "/api/cli-tools/skill-toggle-global" : "/api/cli-tools/skill-toggle",
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(
              v.scope === "global"
                ? { skillIds: [v.id], enabled: !!v.enabled }
                : { agentId: v.scope || scope, skillIds: [v.id], enabled: !!v.enabled }
            ),
          }
        );
        const d = await res.json().catch(() => ({}));
        if (!res.ok || d.skipped?.length) {
          throw new Error(d.skipped?.[0]?.reason || d.error || `HTTP ${res.status}`);
        }
        patchItem(msgId, (r) => r.id === v.id, {
          status: "done",
          note: v.enabled ? "Enabled" : "Disabled",
        });
        addStepTo(msgId, {
          kind: "result",
          label: v.enabled ? "Enabled" : "Disabled",
          detail: v.id,
        });
        onRefresh?.();
      } catch (e) {
        addStepTo(msgId, { kind: "error", label: "Toggle failed", detail: e.message || String(e) });
        patchItem(msgId, (r) => r.id === v.id, { status: "error", note: e.message || String(e) });
      }
    },
    [onRefresh, scope]
  );

  const onAction = useCallback(
    (action, msgId, value) => {
      if (action === "install") return applyInstall(msgId, value);
      if (action === "combo") return applyCombo(msgId, value);
      if (action === "toggle") return applyToggle(msgId, value);
      return apply(action, msgId, value);
    },
    [apply, applyCombo, applyInstall, applyToggle]
  );

  useEffect(() => {
    const el = document.querySelector("[data-ai-library-scroll]");
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages]);

  const modelName = modelById.get(selectedModels[0])?.name || "";

  return (
    <div className="relative flex min-h-0 flex-1 overflow-hidden rounded-lg border border-border-subtle bg-surface-2/30">
      <aside
        className={`${showSessions ? "flex" : "hidden"} absolute inset-y-0 left-0 z-30 w-56 flex-col gap-2 border-r border-border-subtle bg-surface p-2 shadow-xl sm:static sm:z-auto sm:flex sm:w-48 sm:bg-surface-2/40 sm:shadow-none`}
      >
        <button
          type="button"
          onClick={handleNewChat}
          className="flex items-center gap-1.5 rounded-lg border border-border-subtle bg-surface px-2.5 py-2 text-[11px] font-medium text-text-main hover:bg-surface-2"
        >
          <span className="material-symbols-outlined text-[14px]">add</span>
          New chat
        </button>
        <div className="min-h-0 flex-1 space-y-1 overflow-y-auto">
          {sessions.map((s) => (
            <div
              key={s.id}
              className={`group flex items-center gap-1 rounded-lg px-1.5 py-1 ${
                s.id === activeId ? "bg-primary/15 text-primary" : "text-text-main hover:bg-surface-2"
              }`}
            >
              <button
                type="button"
                onClick={() => handleSwitch(s.id)}
                className="min-w-0 flex-1 truncate text-left text-[11px]"
                title={s.title}
              >
                {s.title}
              </button>
              <button
                type="button"
                onClick={() => handleDeleteSession(s.id)}
                aria-label={`Delete ${s.title}`}
                className="shrink-0 text-text-muted opacity-0 transition hover:text-red-400 group-hover:opacity-100"
              >
                <span className="material-symbols-outlined text-[14px]">close</span>
              </button>
            </div>
          ))}
        </div>
        <p className="px-1 text-[10px] text-text-muted">{sessions.length} sesi · lokal</p>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col gap-3 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-[18px] text-primary">auto_awesome</span>
            <div>
              <h2 className="text-sm font-semibold text-text-main">AI Library</h2>
              <p className="text-[11px] text-text-muted">
                Ask a provider to organise {catalog.length} skills — token-saved, no full SKILL.md sent.
              </p>
            </div>
          </div>
          <div className="flex w-full items-center gap-2 sm:w-auto">
            <button
              type="button"
              onClick={() => setShowSessions((v) => !v)}
              aria-label="Sessions"
              className="flex size-8 shrink-0 items-center justify-center rounded-xl border border-border-subtle bg-surface text-text-muted sm:hidden"
            >
              <span className="material-symbols-outlined text-[16px]">menu</span>
            </button>
            <button
              type="button"
              onClick={() => onRefresh?.()}
              aria-label="Rescan skills"
              title="Rescan skills"
              className="flex size-8 shrink-0 items-center justify-center rounded-xl border border-border-subtle bg-surface text-text-muted hover:text-text-main"
            >
              <span className="material-symbols-outlined text-[16px]">refresh</span>
            </button>
          </div>
        </div>

        <div data-ai-library-scroll className="min-h-0 flex-1 space-y-4 overflow-y-auto">
          {messages.length === 0 ? (
            <div className="flex min-h-[16rem] flex-col items-center justify-center px-2 py-6 text-center">
              <div className="mb-4 flex size-14 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-500/90 to-sky-500/90 text-white shadow-xl shadow-indigo-500/20">
                <span className="material-symbols-outlined text-[28px] text-white">auto_awesome</span>
              </div>
              <h3 className="text-lg font-semibold text-text-main">Ada yang bisa saya bantu?</h3>
              <p className="mb-6 max-w-sm text-sm text-text-muted">
                Tanyakan provider AI untuk mengurus skill library kamu — dedupe, kategorisasi, combo, atau prune.
              </p>
              <div className="grid w-full max-w-md grid-cols-1 gap-2 sm:grid-cols-2">
                {SUGGESTIONS.map((s) => (
                  <button
                    key={s.taskId}
                    type="button"
                    onClick={() => sendTemplate(s)}
                    className="rounded-xl border border-border-subtle bg-surface-2/40 px-4 py-3 text-left transition hover:border-primary/40 hover:bg-primary/10"
                  >
                    <span className="block text-xs font-semibold text-text-main">{s.label}</span>
                    <span className="mt-0.5 block text-[11px] text-text-muted">{s.sub}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg) => (
              <MessageBubble
                key={msg.id}
                msg={msg}
                modelName={modelName}
                onAction={onAction}
              />
            ))
          )}
        </div>

        <div className="rounded-2xl border border-border-subtle bg-surface px-3 pt-3 pb-2 focus-within:border-primary/50">
          <textarea
            ref={textareaRef}
            value={prompt}
            onChange={(e) => {
              setPrompt(e.target.value);
              autoResize();
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                if (canSend) runTurn();
              }
            }}
            placeholder="Tanya AI Library — e.g. “remove non functional skills for development like healthcare etc”"
            rows={2}
            className="w-full resize-none bg-transparent text-sm text-text-main placeholder:text-text-muted focus:outline-none"
          />
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex w-40 items-center gap-1.5 sm:w-56">
                <ModelPicker
                  groups={providerGroups}
                  selected={selectedModels}
                  single
                  onToggle={(id) => setSelectedModels([id])}
                  onClear={() => setSelectedModels([])}
                  placeholder="Pick a model…"
                />
                {pickerHint}
              </div>
              <select
                value={scope}
                onChange={(e) => setScope(e.target.value)}
                disabled={busy}
                className="rounded border border-border-subtle bg-surface px-1.5 py-0.5 text-[11px] text-text-main disabled:opacity-50"
              >
                {SCOPES.map((s) => (
                  <option key={s} value={s}>
                    {s === "all" ? "All agents" : s === "global" ? "Global (root)" : s}
                  </option>
                ))}
              </select>
              <span className="hidden text-[10px] text-text-muted sm:inline">Enter untuk kirim • Shift+Enter baris baru</span>
            </div>
            <button
              type="button"
              onClick={() => (busy ? abort() : runTurn())}
              disabled={!busy && !canSend}
              aria-label={busy ? "Stop" : "Send"}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-sky-500 text-white shadow-md shadow-indigo-500/20 transition hover:from-indigo-400 hover:to-sky-400 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <span className="material-symbols-outlined text-[16px] text-white">
                {busy ? "stop" : "arrow_upward"}
              </span>
            </button>
          </div>
        </div>
        <p className="text-center text-[10px] text-text-muted">AI dapat membuat kesalahan. Periksa kembali informasi penting.</p>
      </div>
    </div>
  );
}