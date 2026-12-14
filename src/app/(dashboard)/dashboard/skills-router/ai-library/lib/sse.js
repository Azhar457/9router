"use client";

import { useEffect, useRef, useState } from "react";

// SSE framing for the chat relay's OpenAI-style stream.
//
// The reader hands over raw decoded text; this turns it into normalized events
// and keeps any partial trailing line for the next chunk. Pure, no DOM/network.
export function parseSseChunk(chunk, buffer = "") {
  const lines = (buffer + chunk).split("\n");
  const rest = lines.pop() || "";
  const events = [];

  for (const line of lines) {
    const s = line.trim();
    if (!s.startsWith("data:")) continue;
    const payload = s.slice(5).trim();
    if (!payload || payload === "[DONE]") continue;

    let j;
    try {
      j = JSON.parse(payload);
    } catch {
      continue;
    }
    if (j.error) {
      events.push({
        error: typeof j.error === "string" ? j.error : j.error.message || "stream error",
      });
      continue;
    }

    const delta = j.choices?.[0]?.delta;
    if (!delta) continue;
    if (typeof delta.reasoning_content === "string" && delta.reasoning_content) {
      events.push({ reasoning: delta.reasoning_content });
    }
    if (Array.isArray(delta.tool_calls) && delta.tool_calls.length) {
      events.push({ toolName: delta.tool_calls[0]?.function?.name || "" });
    }
    if (typeof delta.content === "string" && delta.content) {
      events.push({ content: delta.content });
    }
  }

  return { events, buffer: rest };
}

export default parseSseChunk;