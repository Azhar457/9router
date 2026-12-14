"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { parseSseChunk } from "../lib/sse.js";
import { parseReply } from "../lib/parseReply.js";

const DETAIL_CAP = 1200;

function cap(s) {
  return s && s.length > DETAIL_CAP ? `${s.slice(0, DETAIL_CAP)}…` : s;
}

const SYSTEM =
  "You are a skill-library librarian. Given a list of skills and a task, " +
  "return STRICT JSON, no prose, no markdown fences, no comments. " +
  "To talk normally, return {\"type\":\"message\",\"text\":\"<reply>\"}. " +
  "To propose actions, return an array whose objects have \"type\" " +
  '(one of: dedupe|category|combo|prune|install|toggle) and fields for that type. ' +
  "You never execute anything: the dashboard shows your proposal and the user confirms it. " +
  "When the user asks to install a skill from GitHub, use an install entry with the " +
  "owner/name repo taken from the web context (never invent one). " +
  "When the user asks to enable/disable a skill, use a toggle entry " +
  '{"type":"toggle","id":"<id>","enabled":true|false,"scope":"<agentId|global>"} — ' +
  'scope "global" for the root toggle, or an agent id for that agent.';

const BY_TASK = {
  dedupe:
    'Find near-duplicate skills (same name, overlapping description, or same repo). Return: [{"type":"dedupe","a":"<id>","b":"<id>","reason":"short reason"}]',
  categorise:
    'Assign each skill exactly one category from this list: design, workflow, research, video-audio, web, coding, security, productivity, meta. Return: [{"type":"category","id":"<id>","category":"<one>"}]',
  combos:
    'Suggest 3-5 named combos of skills that belong together for a real user goal. Return: [{"type":"combo","name":"<slug>","title":"<label>","skills":["<id>",...]}]',
  prune:
    'Flag skills that look low-value, too large, or redundant. Return at most 40 entries, highest-value first: [{"type":"prune","id":"<id>","reason":"short reason"}]',
  auto:
    'Follow the user instruction. If they ask to delete/remove skills, return one prune entry per skill to remove (id must exist in the catalog, max 60): [{"type":"prune","id":"<id>","reason":"short reason"}]. ' +
    'If they ask to install/add a skill from GitHub, return [{"type":"install","repo":"<owner/name>","reason":"short reason"}]. ' +
    'If they ask to enable/disable (turn on/off) a skill, return one toggle entry per skill: [{"type":"toggle","id":"<id>","enabled":true|false,"scope":"<agentId|global>","reason":"short reason"}]. ' +
    "scope must be \"global\" to change the root toggle, or an agent id from the catalog to change that agent's toggle. " +
    "If they ask for duplicates, return dedupe entries. If they ask for combos, return combo entries. " +
    'If they only ask a question, return {"type":"message","text":"<answer>"}.',
};

// Props:
//   catalog — the skill-router rows (id/name/description/sizeChars)
//   model   — selected model (requestModel + maxOutput)
//   addStep / patchStep / patchMessage — transcript writers, keyed by message id
export function useChatStream({ catalog, model, addStep, patchStep, patchMessage, msgId: msgIdProp }) {
  const [busy, setBusy] = useState(false);
  const abortRef = useRef(null);
  const slim = (catalog || []).map((r) => ({
    id: r.id,
    name: r.name,
    desc: (r.description || "").slice(0, 160),
    kb: Math.round((r.sizeChars || 0) / 1024),
    enabled: r.enabled,
  }));

  const run = useCallback(
    async ({ taskId = "auto", goal = "", comboSkills = [], messageId } = {}) => {
      if (!model) throw new Error("Pick a model first.");
      const target = messageId || msgIdProp;
      if (!target) throw new Error("No assistant message to append to.");
      const task = taskId || "auto";

      // Live web/repo context: a URL in the ask (or a github/install intent) is
      // fetched server-side so the model reads the README and repo shape instead
      // of guessing from a URL string.
      const urls = [...new Set((goal.match(/https?:\/\/[^\s)>"']+/g) || []))].slice(0, 5);
      const wantsRepo = /github|\binstall\b|\bpasang\b|\brepo\b/i.test(goal);
      let webContext = "";
      if (urls.length || wantsRepo) {
        try {
          const ctxRes = await fetch("/api/cli-tools/url-context", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(urls.length ? { urls } : { query: goal.slice(0, 200) }),
          });
          if (ctxRes.ok) webContext = (await ctxRes.json()).context || "";
        } catch {
          /* context is best-effort */
        }
      }

      const query =
        task === "combos" && comboSkills.length
          ? `Task: build a combo from these skills: ${comboSkills.join(", ")}` +
            (goal ? `\nUser goal: ${goal}` : "")
          : `Task: ${task === "auto" ? "follow the user instruction" : task}. Catalog (${slim.length} skills):\n` +
            JSON.stringify(slim, null, 0) +
            `\n${BY_TASK[task] || BY_TASK.auto}${goal ? `\nUser context: ${goal}` : ""}` +
            (webContext ? `\n\nWeb context fetched just now:\n${webContext}` : "");

      const controller = new AbortController();
      abortRef.current = controller;
      setBusy(true);

      let text = "";
      let reasoning = "";
      let sawThinking = false;
      let sawTool = false;
      let sawAnswer = false;
      const startedAt = Date.now();

      try {
        addStep({
          kind: "request",
          label: "Request sent",
          detail: `${slim.length} skills · ${(query.length / 1024).toFixed(1)} KB${
            webContext ? " · with web context" : ""
          }`,
          status: "running",
        });
        if (webContext) {
          addStep({
            kind: "call",
            label: "url-context",
            detail: cap(`${urls.length ? urls.join(", ") : "GitHub repo search"} · ${webContext.length} chars`),
            status: "running",
          });
        }

        const res = await fetch("/api/developer/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            model: model.requestModel,
            messages: [
              { role: "system", content: SYSTEM },
              { role: "user", content: query },
            ],
            stream: true,
            temperature: 0.2,
            max_tokens: model.maxOutput || 8192,
          }),
        });
        if (!res.ok) {
          const d = await res.json().catch(() => ({}));
          throw new Error(d.error?.message || d.error || `HTTP ${res.status}`);
        }

        const ctype = res.headers.get("content-type") || "";
        if (ctype.includes("text/event-stream")) {
          const reader = res.body.getReader();
          const decoder = new TextDecoder();
          let buf = "";
          for (;;) {
            const { value, done } = await reader.read();
            if (done) break;
            buf += decoder.decode(value, { stream: true });
            const { events, buffer: rest } = parseSseChunk(buf, buf.slice(0, buf.lastIndexOf("\n") + 1));
            buf = rest;
            for (const ev of events) {
              if (ev.error) throw new Error(ev.error);
              if (ev.reasoning) {
                reasoning += ev.reasoning;
                if (!sawThinking) {
                  sawThinking = true;
                  addStep({ kind: "thinking", label: "Thinking", detail: "", status: "running" });
                }
                patchStep({ kind: "thinking", detail: cap(reasoning.slice(-800)), status: "running" });
              }
              if (ev.toolName && !sawTool) {
                sawTool = true;
                addStep({
                  kind: "call",
                  label: `Tool call · ${ev.toolName}`,
                  detail: "",
                  status: "running",
                });
              }
              if (ev.content) {
                text += ev.content;
                const head = text.trimStart().slice(0, 40);
                const isAction = /^[[{]/.test(head) || head.includes('"type"');
                if (!sawTool) {
                  sawTool = true;
                  addStep({ kind: "call", label: "Drafting skill actions", detail: "", status: "running" });
                }
                patchStep({ kind: "call", detail: `${text.length} chars` });
                if (!sawAnswer) {
                  sawAnswer = true;
                  addStep({ kind: "answer", label: "Replying", detail: "", status: "running" });
                }
                patchStep({ kind: "answer", detail: `${text.length} chars` });
              }
            }
          }
        } else {
          // Provider/file ignored stream — fall back to the plain JSON body.
          const d = await res.json();
          const choice = d.choices?.[0];
          text = [choice?.message?.content, choice?.message?.reasoning_content, choice?.text]
            .filter((s) => typeof s === "string" && s.trim())
            .join("\n")
            .trim();
          reasoning = choice?.message?.reasoning_content || "";
        }

        const finalText = text.trim() || reasoning.trim();
        if (!finalText) {
          throw new Error("Provider returned an empty answer (reasoning-only or filtered).");
        }
        // Parse JSON out of the response (it may have fences despite instructions).
        const parsed = parseReply(finalText);
        const results = parsed.results && parsed.results.length ? parsed.results : null;
        patchStep({ kind: "thinking", status: "done" });
        patchStep({ kind: "call", status: "done" });
        patchStep({ kind: "answer", status: "done" });
        addStep({
          kind: "result",
          label: parsed.results ? `Parsed ${parsed.results.length} action(s)` : "Reply ready",
          detail: `${((Date.now() - startedAt) / 1000).toFixed(1)}s · ${finalText.length} chars`,
        });
        patchMessage(target, {
          pending: false,
          phase: undefined,
          live: "",
          raw: finalText,
          results,
          text: parsed.message || (results ? "" : finalText),
        });
        return { raw: finalText, results, message: parsed.message || null };
      } catch (e) {
        if (controller.signal.aborted) {
          addStep({ kind: "error", label: "Stopped", detail: "stopped by user" });
          patchMessage(target, { pending: false, phase: undefined, error: "Stopped by user." });
          return;
        }
        const msg = cap(e.message || String(e));
        addStep({ kind: "error", label: "Failed", detail: msg });
        patchMessage(target, { pending: false, phase: undefined, error: msg });
      } finally {
        abortRef.current = null;
        setBusy(false);
      }
    },
    [addStep, model, patchMessage, patchStep]
  );

  // Abort on unmount so a discarded request cannot write into a dead component.
  useEffect(() => () => abortRef.current?.abort(), []);

  return { run, busy, abort: () => abortRef.current?.abort() };
}