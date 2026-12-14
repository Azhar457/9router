"use client";

import { useCallback, useEffect, useRef, useState } from "react";

// Session store: localStorage, per browser. Pending assistants become an
// error on restore so nothing looks like it is still running.
export const SESSIONS_KEY = "ai-library.sessions.v1";
const ACTIVE_KEY = "ai-library.activeSessionId.v1";
export const MAX_SESSIONS = 50;

export function makeSession() {
  const id =
    globalThis.crypto?.randomUUID?.() || `s${Date.now()}${Math.random().toString(16).slice(2)}`;
  return { id, title: "New chat", createdAt: Date.now(), updatedAt: Date.now(), messages: [] };
}

function loadSessions() {
  let list = [];
  try {
    const raw = JSON.parse(globalThis.localStorage.getItem(SESSIONS_KEY) || "[]");
    if (Array.isArray(raw)) list = raw;
  } catch {}
  list = list.map((s) => ({
    ...s,
    messages: (s.messages || []).map((m) =>
      m.pending ? { ...m, pending: false, error: "Interrupted — send again." } : m
    ),
  }));
  if (!list.length) list = [makeSession()];
  const stored = globalThis.localStorage.getItem(ACTIVE_KEY);
  const active = list.some((s) => s.id === stored) ? stored : list[0].id;
  return { list, active };
}

function writeSessions(list, activeId) {
  try {
    globalThis.localStorage.setItem(SESSIONS_KEY, JSON.stringify(list.slice(0, MAX_SESSIONS)));
    globalThis.localStorage.setItem(ACTIVE_KEY, activeId);
  } catch {}
}

export function useSessions() {
  const [sessions, setSessions] = useState([]);
  const [activeId, setActiveId] = useState("");
  const [messages, setMessages] = useState([]);
  const [sessionsReady, setSessionsReady] = useState(false);
  const sessionsRef = useRef(sessions);
  sessionsRef.current = sessions;

  // Hydrate once (browser-only). Pending replies are flagged as interrupted.
  useEffect(() => {
    const { list, active } = loadSessions();
    setSessions(list);
    setActiveId(active);
    setMessages(list.find((s) => s.id === active)?.messages || []);
    setSessionsReady(true);
  }, []);

  // Write the active conversation back on every change (title = first prompt).
  useEffect(() => {
    if (!sessionsReady || !activeId) return;
    setSessions((prev) => {
      const next = prev.map((s) => {
        if (s.id !== activeId) return s;
        const firstUser = messages.find((m) => m.role === "user");
        return {
          ...s,
          messages,
          updatedAt: Date.now(),
          title:
            s.title !== "New chat" ? s.title : firstUser ? firstUser.text.slice(0, 60) : s.title,
        };
      });
      writeSessions(next, activeId);
      return next;
    });
  }, [messages, activeId, sessionsReady]);

  const switchSession = useCallback(
    (id) => {
      if (id !== activeId) {
        const s = sessionsRef.current.find((x) => x.id === id);
        setActiveId(id);
        setMessages(s?.messages || []);
      }
    },
    [activeId]
  );

  const newChat = useCallback(() => {
    const s = makeSession();
    setSessions((prev) => [s, ...prev].slice(0, MAX_SESSIONS));
    setActiveId(s.id);
    setMessages([]);
  }, []);

  const deleteSession = useCallback((id) => {
    const remaining = sessionsRef.current.filter((s) => s.id !== id);
    const fallback = remaining[0] || makeSession();
    const next = remaining.length ? remaining : [fallback];
    writeSessions(next, activeId === id ? fallback.id : activeId);
    setSessions(next);
    if (id === activeId) {
      setActiveId(fallback.id);
      setMessages(fallback.messages || []);
    }
  }, [activeId]);

  const clearMessages = useCallback(() => setMessages([]), []);

  // Write-through: patch the transcript and mirror it into the session store.
  const updateMessages = useCallback(
    (updater) => {
      setMessages((prev) => {
        const next = typeof updater === "function" ? updater(prev) : updater;
        // Mirror into the store immediately so the transcript survives a reload.
        if (next !== prev) {
          setSessions((s2) =>
            s2.map((s) => (s.id === activeId ? { ...s, messages: next, updatedAt: Date.now() } : s))
          );
        }
        return next;
      });
    },
    [activeId]
  );

  return { sessions, activeId, messages, sessionsReady, switchSession, newChat, deleteSession, clearMessages, updateMessages };
}