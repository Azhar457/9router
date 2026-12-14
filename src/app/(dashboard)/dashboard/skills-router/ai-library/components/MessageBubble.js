"use client";

import { useState } from "react";
import Markdown from "./Markdown.js";

const STEP_META = {
  request: { icon: "send", cls: "text-sky-400" },
  thinking: { icon: "psychology", cls: "text-indigo-400" },
  call: { icon: "build", cls: "text-amber-400" },
  answer: { icon: "chat", cls: "text-emerald-400" },
  result: { icon: "check_circle", cls: "text-emerald-400" },
  error: { icon: "error", cls: "text-red-400" },
};

// One message row. User bubbles are right-aligned with plain text; assistant
// bubbles render markdown, a collapsible activity trace (every request, thought,
// tool call and result — with relative timestamps), pending phases, or the
// action results the user can Confirm/Cancel. Nothing happens silently: every
// mutation keeps a visible status in the transcript.
export default function MessageBubble({ msg, modelName, onAction }) {
  const isUser = msg.role === "user";
  const showSteps = !isUser && msg.steps?.length > 0;

  return (
    <div className={`flex gap-2.5 ${isUser ? "flex-row-reverse" : ""}`}>
      <div
        className={
          isUser
            ? "flex size-8 shrink-0 items-center justify-center rounded-xl bg-surface-2 text-[10px] font-semibold text-text-muted"
            : "flex size-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-sky-500 shadow-md shadow-indigo-500/20"
        }
      >
        {isUser ? (
          "You"
        ) : (
          <span className="material-symbols-outlined text-[16px] text-white">auto_awesome</span>
        )}
      </div>
      <div
        className={`min-w-0 max-w-[85%] break-words rounded-2xl px-4 py-2.5 text-sm ${
          isUser
            ? "whitespace-pre-wrap rounded-tr-md border border-border-subtle bg-surface-2 text-text-main"
            : "rounded-tl-md border border-border-subtle bg-surface text-text-main"
        }`}
      >
        {showSteps && (
          <details open={!!msg.pending} className="mb-2 rounded-lg border border-border-subtle bg-surface-2/40">
            <summary className="flex cursor-pointer select-none items-center gap-1 px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-text-muted">
              <span className="material-symbols-outlined text-[13px]">account_tree</span>
              Activity · {msg.steps.length}
            </summary>
            <ol className="space-y-1 px-2 pb-2">
              {msg.steps.map((s, i) => {
                const meta = STEP_META[s.kind] || STEP_META.call;
                const rel = msg.startedAt ? (s.at - msg.startedAt) / 1000 : 0;
                return (
                  <li key={i} className="flex items-start gap-1.5 text-[11px]">
                    <span className={`material-symbols-outlined mt-0.5 shrink-0 text-[13px] ${meta.cls}`}>
                      {meta.icon}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className={`truncate text-text-main ${s.status === "running" ? "animate-pulse" : ""}`}>
                          {s.label}
                        </span>
                        <span className="shrink-0 font-mono text-[10px] text-text-muted">
                          +{rel.toFixed(1)}s
                        </span>
                      </div>
                      {s.detail && (
                        <div
                          className="truncate font-mono text-[10px] text-text-muted"
                          title={s.detail}
                        >
                          {s.detail}
                        </div>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
          </details>
        )}

        {msg.pending ? (
          <div className="flex flex-col gap-1.5">
            <span className="animate-pulse text-text-muted">
              {msg.phase === "thinking"
                ? "Thinking…"
                : msg.phase === "tool"
                  ? msg.toolName
                    ? `Calling tool: ${msg.toolName}…`
                    : "Preparing skill actions…"
                  : msg.phase === "answering"
                    ? "Replying…"
                    : `Asking ${modelName || "provider"}…`}
            </span>
            {msg.phase === "thinking" && msg.reasoning && (
              <details className="text-[11px] text-text-muted">
                <summary className="cursor-pointer select-none">Thinking</summary>
                <pre className="mt-1 max-h-32 overflow-auto whitespace-pre-wrap font-sans">
                  {msg.reasoning.slice(-1500)}
                </pre>
              </details>
            )}
            {msg.phase === "answering" && msg.live && <Markdown text={msg.live} />}
          </div>
        ) : msg.error ? (
          <span className="text-red-400">{msg.text || msg.error}</span>
        ) : msg.results ? (
          <>
            {msg.text && !/^\s*[[{]/.test(msg.text) && <Markdown text={msg.text} />}
            <ActionResults msg={msg} onAction={onAction} />
          </>
        ) : msg.raw ? (
          /[[{][\s\S]*["']?:/.test(msg.text) || /^\s*[[{]/.test(msg.text) ? (
            <span className="text-text-muted">
              Jawaban AI tidak lengkap/valid — coba kirim ulang. (Detail ada di bagian bawah.)
            </span>
          ) : (
            <Markdown text={msg.text} />
          )
        ) : (
          <Markdown text={msg.text} />
        )}

        {!isUser && msg.raw && (
          <details className="mt-1 text-[10px] text-text-muted">
            <summary className="cursor-pointer">Detail</summary>
            <pre className="mt-1 max-h-40 overflow-auto rounded bg-surface-2 px-2 py-1 font-mono text-[10px] text-text-main">
              {msg.raw}
            </pre>
          </details>
        )}
      </div>
    </div>
  );
}

function ActionResults({ msg, onAction }) {
  const want = msg.resultType;
  const items = msg.results.filter((r) => r.type !== "message" && (!want || r.type === want));
  const prunes = msg.results.filter((r) => r.type === "prune" && r.status !== "done");

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-primary">
        <span className="material-symbols-outlined text-[13px]">build</span>
        tool · skill-actions
      </div>
      {items.length === 0 ? (
        <span className="text-text-muted">No entries for this task yet.</span>
      ) : (
        <div className="flex flex-col gap-1.5">
          {items.map((r, i) => (
            <ActionRow key={`${msg.id}:${r.type}:${r.id || r.a}:${r.b || ""}:${i}`} r={r} onAction={onAction} />
          ))}
        </div>
      )}
      {prunes.length > 1 && (
        <BulkDelete ids={prunes.map((r) => r.id).filter(Boolean)} onAction={onAction} />
      )}
    </div>
  );
}

function ActionRow({ r, onAction }) {
  const running = r.status === "running";
  const finished = r.status === "done" || r.status === "error";
  return (
    <div
      className={`flex items-start justify-between gap-2 rounded-lg px-2.5 py-1.5 ${
        r.status === "done"
          ? "bg-emerald-500/10"
          : r.status === "error"
            ? "bg-red-500/10"
            : "bg-surface-2/50"
      }`}
    >
      <div className="min-w-0">
        <ActionText r={r} />
        {r.note && (
          <div
            className={`mt-0.5 text-[10px] font-medium ${
              r.status === "done" ? "text-emerald-400" : "text-red-400"
            }`}
          >
            {r.status === "done" ? "✓ " : "✗ "}
            {r.note}
            {(r.id || r.b) ? ` · ${r.id || r.b}` : ""}
          </div>
        )}
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-1">
        {running && <span className="animate-pulse text-[10px] text-text-muted">running…</span>}
        {!finished && !running && r.type === "dedupe" && (
          <>
            <ConfirmButton
              onConfirm={() => onAction("dedupe-disable", r.b)}
              label={`Confirm disable ${r.b}`}
              tone="warn"
            />
            <ConfirmButton
              onConfirm={() => onAction("dedupe-delete", r.b)}
              label="Confirm delete"
              tone="danger"
            />
          </>
        )}
        {!finished && !running && r.type === "prune" && (
          <>
            <ConfirmButton
              onConfirm={() => onAction("prune-disable", r.id)}
              label="Confirm disable"
              tone="warn"
            />
            <ConfirmButton
              onConfirm={() => onAction("prune-delete", r.id)}
              label="Confirm delete"
              tone="danger"
            />
          </>
        )}
        {!finished && !running && r.type === "install" && (
          <button
            type="button"
            onClick={() => onAction("install", r.repo)}
            className="rounded border border-primary/40 bg-primary/10 px-2 py-0.5 text-[10px] font-medium text-primary hover:bg-primary/20"
          >
            Install
          </button>
        )}
        {!finished && !running && r.type === "combo" && (
          <button
            type="button"
            onClick={() => onAction("combo", r)}
            className="rounded border border-primary/40 bg-primary/10 px-2 py-0.5 text-[10px] font-medium text-primary hover:bg-primary/20"
          >
            Save combo
          </button>
        )}
        {!finished && !running && r.type === "toggle" && (
          <ConfirmButton
            onConfirm={() => onAction("toggle", r)}
            label={r.enabled ? "Confirm enable" : "Confirm disable"}
            tone={r.enabled ? "ok" : "default"}
          />
        )}
      </div>
    </div>
  );
}

function ActionText({ r }) {
  if (r.type === "dedupe") {
    return (
      <span className="text-[12px] text-text-main">
        <b>{r.a}</b> ≈ <b>{r.b}</b>
        {r.reason && <span className="text-text-muted"> — {r.reason}</span>}
      </span>
    );
  }
  if (r.type === "category") {
    return (
      <span className="text-[12px] text-text-main">
        <b>{r.id}</b> → <span className="text-primary">{r.category}</span>
      </span>
    );
  }
  if (r.type === "combo") {
    return (
      <div>
        <span className="text-[12px] font-semibold text-text-main">{r.title || r.name}</span>
        <div className="text-[10px] text-text-muted">{r.skills?.join(", ")}</div>
      </div>
    );
  }
  if (r.type === "prune") {
    return (
      <span className="text-[12px] text-text-main">
        <b>{r.id}</b>
        {r.reason && <span className="text-text-muted"> — {r.reason}</span>}
      </span>
    );
  }
  if (r.type === "toggle") {
    return (
      <span className="text-[12px] text-text-main">
        <b>{r.id}</b> → <span className={r.enabled ? "text-emerald-400" : "text-amber-400"}>{r.enabled ? "enable" : "disable"}</span>
        <span className="text-text-muted">
          {" "}
          ({r.scope || "current"}){r.reason ? ` — ${r.reason}` : ""}
        </span>
      </span>
    );
  }
  return (
    <span className="text-[12px] text-text-main">
      <b>{r.repo}</b>
      {r.reason && <span className="text-text-muted"> — {r.reason}</span>}
    </span>
  );
}

// Two-step confirm: the first click arms a per-row "Confirm …" / "Cancel".
function ConfirmButton({ onConfirm, label, tone }) {
  const [armed, setArmed] = useState(false);
  return (
    <div className="flex items-center gap-1">
      <button
        type="button"
        onClick={() => (armed ? onConfirm() : setArmed(true))}
        className={`rounded border px-2 py-0.5 text-[10px] font-medium ${
          tone === "danger"
            ? "border-red-500/40 bg-red-500/10 text-red-400 hover:bg-red-500/20"
            : "border-amber-500/40 bg-amber-500/10 text-amber-400 hover:bg-amber-500/20"
        }`}
      >
        {armed ? label : label.replace(/^Confirm /, "")}
      </button>
      {armed && (
        <button
          type="button"
          onClick={() => setArmed(false)}
          className="rounded border border-border-subtle px-2 py-0.5 text-[10px] text-text-muted"
        >
          Cancel
        </button>
      )}
    </div>
  );
}

function BulkDelete({ ids, onAction }) {
  return (
    <div className="flex justify-end">
      <ConfirmButton
        onConfirm={() => onAction("prune-all", ids)}
        label={`Confirm delete ${ids.length}`}
        tone="danger"
      />
    </div>
  );
}