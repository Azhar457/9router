// SSE parity on the real SvelteKit route: drive POST with a streaming Request
// through the real handleChat, with only deep dependencies mocked. This is a
// sibling of sveltekit-chat-route.test.js because vi.doMock there persists.
import { describe, it, expect, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({
  handleChatCore: vi.fn(),
  initTranslators: vi.fn(),
}));
const state = vi.hoisted(() => ({ sseBody: null }));

vi.mock("@/lib/localDb", () => ({
  getSettings: async () => ({ requireApiKey: false, comboStrategy: "fallback" }),
  getModelAliases: async () => ({}),
  getComboByName: async () => null,
  getProviderNodes: async () => [],
  getCombos: async () => [],
  getProviderConnections: async () => [],
  getProviderConnectionById: async () => null,
  getCustomModels: async () => [],
}));
vi.mock("@/lib/disabledModelsDb", () => ({ getDisabledModels: async () => ({}) }));
vi.mock("@/lib/db/repos/combosRepo.js", () => ({ getCombos: async () => [] }));
vi.mock("@/lib/db/repos/apiKeysRepo.js", () => ({ getApiKeyByKey: async () => null }));
vi.mock("@/lib/usageDb.js", () => ({ saveRequestUsage: vi.fn() }));
vi.mock("@/sse/services/auth.js", () => ({
  getProviderCredentials: async () => ({ connectionId: "conn", connectionName: "mock" }),
  markAccountUnavailable: vi.fn(async () => ({ shouldFallback: false })),
  clearAccountError: vi.fn(),
  extractApiKey: (request) =>
    request.headers.get("Authorization")?.slice(7) || request.headers.get("x-api-key") || null,
  isValidApiKey: async () => true,
}));
vi.mock("@/sse/services/tokenRefresh.js", () => ({
  checkAndRefreshToken: async (_provider, credentials) => credentials,
  updateProviderCredentials: vi.fn(),
}));
vi.mock("open-sse/handlers/chatCore.js", () => ({ handleChatCore: mocks.handleChatCore }));
vi.mock("open-sse/translator/index.js", () => ({ initTranslators: mocks.initTranslators }));

const { POST } = await import("../../sveltekit/src/routes/v1/chat/completions/+server.ts");

const enc = new TextEncoder();
const frame = (delta) => `data: ${JSON.stringify({
  id: "chatcmpl-sse",
  object: "chat.completion.chunk",
  choices: [{ index: 0, delta, finish_reason: null }],
})}\n\n`;
const SSE_FRAMES = [
  frame({ tool_calls: [{ index: 0, id: "call_1", type: "function", function: { name: "lookup", arguments: "{\"q\":1}" } }] }),
  frame({ content: "found" }),
  "data: [DONE]\n\n",
];
const SSE_TEXT = SSE_FRAMES.join("");

beforeEach(() => {
  vi.clearAllMocks();
  mocks.initTranslators.mockImplementation(() => undefined);
  mocks.handleChatCore.mockImplementation(async () => {
    state.sseBody = new ReadableStream({
      start(controller) {
        for (const frameText of SSE_FRAMES) controller.enqueue(enc.encode(frameText));
        controller.close();
      },
    });
    return {
      success: true,
      response: new Response(state.sseBody, {
        status: 200,
        headers: { "Content-Type": "text/event-stream" },
      }),
    };
  });
});

describe("SvelteKit /v1/chat/completions SSE parity", () => {
  it("passes the real handleChat SSE stream through byte-for-byte", async () => {
    const request = new Request("http://localhost/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer sk-sse",
      },
      body: JSON.stringify({
        stream: true,
        model: "openai/model-a",
        messages: [{ role: "user", content: "stream me" }],
      }),
    });

    const response = await POST({ request });

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/event-stream");
    expect(response.body).toBe(state.sseBody);

    const reader = response.body.getReader();
    const chunks = [];
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
    }
    const bytes = new Uint8Array(chunks.reduce((n, chunk) => n + chunk.length, 0));
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.length;
    }
    expect(new TextDecoder().decode(bytes)).toBe(SSE_TEXT);

    expect(mocks.handleChatCore).toHaveBeenCalledTimes(1);
    const call = mocks.handleChatCore.mock.calls[0][0];
    expect(call.apiKey).toBe("sk-sse");
    expect(call.body).toMatchObject({
      stream: true,
      model: "openai/model-a",
      messages: [{ role: "user", content: "stream me" }],
    });
  });
});
