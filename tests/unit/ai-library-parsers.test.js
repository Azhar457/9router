import { describe, it, expect } from "vitest";
import { parseReply } from "../../src/app/(dashboard)/dashboard/skills-router/ai-library/lib/parseReply.js";
import { parseSseChunk } from "../../src/app/(dashboard)/dashboard/skills-router/ai-library/lib/sse.js";
import { parseRepoSlug } from "../../src/shared/utils/skillRepoSlug.js";

describe("parseReply", () => {
  it("parses a plain message object", () => {
    const r = parseReply('{"type":"message","text":"hello world"}');
    expect(r.message).toBe("hello world");
    expect(r.results).toBeUndefined();
  });

  it("parses an action array", () => {
    const r = parseReply('[{"type":"prune","id":"a1","reason":"dead"},{"type":"install","repo":"o/r","reason":"new"}]');
    expect(r.results).toHaveLength(2);
    expect(r.results[0]).toMatchObject({ type: "prune", id: "a1" });
    expect(r.results[1]).toMatchObject({ type: "install", repo: "o/r" });
  });

  it("strips code fences before parsing", () => {
    const r = parseReply('```json\n{"type":"message","text":"fenced"}\n```');
    expect(r.message).toBe("fenced");
  });

  it("returns prose as a message for non-JSON text", () => {
    expect(parseReply("just some prose")).toEqual({ message: "just some prose" });
  });

  it("salvages complete objects from a truncated array", () => {
    const r = parseReply('[{"type":"prune","id":"a1"},{"type":"prune","id":"a2"}');
    expect(r.results).toHaveLength(2);
  });
});

describe("parseSseChunk", () => {
  it("extracts complete SSE events and keeps the partial buffer", () => {
    const { events, buffer } = parseSseChunk(
      'data: {"choices":[{"delta":{"content":"hi"}}]}\n\ndata: {"choices":[{"delta":{"con',
      ""
    );
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ content: "hi" });
    expect(buffer).toContain('"con');
  });

  it("appends to a prior buffer", () => {
    const first = parseSseChunk('data: {"choices":[{"delta":{"con', "");
    expect(first.buffer).toBe('data: {"choices":[{"delta":{"con');
    const second = parseSseChunk('tent":" there"}}]}\n\n', first.buffer);
    expect(second.events).toHaveLength(1);
    expect(second.events[0]).toMatchObject({ content: " there" });
    expect(second.buffer).toBe("");
  });

  it("emits reasoning and tool-call name events", () => {
    const { events } = parseSseChunk(
      'data: {"choices":[{"delta":{"reasoning_content":"hmm"}}]}\n\n' +
        'data: {"choices":[{"delta":{"tool_calls":[{"function":{"name":"skill-toggle"}}]}}]}\n\n',
      ""
    );
    expect(events).toContainEqual({ reasoning: "hmm" });
    expect(events).toContainEqual({ toolName: "skill-toggle" });
  });

  it("surfaces error events", () => {
    const { events } = parseSseChunk('data: {"error":"boom"}\n\n', "");
    expect(events[0].error).toBe("boom");
  });
});

describe("parseRepoSlug", () => {
  it("parses owner/name", () => {
    expect(parseRepoSlug("feitangyuan/onetake")).toEqual({
      owner: "feitangyuan",
      name: "onetake",
      repo: "feitangyuan/onetake",
    });
  });

  it("parses a GitHub URL and strips .git", () => {
    expect(parseRepoSlug("https://github.com/pyang5166/gbro-collage-broll.git")).toEqual({
      owner: "pyang5166",
      name: "gbro-collage-broll",
      repo: "pyang5166/gbro-collage-broll",
    });
  });

  it("rejects traversal and malformed slugs", () => {
    expect(parseRepoSlug("../etc/passwd")).toBeNull();
    expect(parseRepoSlug("https://github.com/.hidden/repo")).toBeNull();
    expect(parseRepoSlug("noseparator")).toBeNull();
    expect(parseRepoSlug("")).toBeNull();
    expect(parseRepoSlug(undefined)).toBeNull();
  });
});