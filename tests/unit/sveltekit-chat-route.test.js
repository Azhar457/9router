// SvelteKit /v1/chat/completions route contract.
// - Fast unit assertions: mocked handler/translator, exact delegation + CORS.
// - Boot-level assertions: resolve through sveltekit/vite.config.ts aliases and
//   drive a real Request through the actual handleChat (transitive deps mocked).
// - Concurrency: two simultaneous first POSTs must initialize translators once.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import sveltekitConfig from "../../sveltekit/vite.config.ts";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

const state = vi.hoisted(() => ({ useRealHandler: false }));
const mocks = vi.hoisted(() => ({
  handleChat: vi.fn(),
  initTranslators: vi.fn(),
  chatCore: vi.fn(),
}));

// Unit tests below see a stubbed handler; the boot test flips the flag,
// resets modules, and gets the real handleChat through the same route module.
vi.mock("@/sse/handlers/chat.js", async (importOriginal) => {
  if (state.useRealHandler) return importOriginal();
  return { handleChat: mocks.handleChat };
});
vi.mock("open-sse/translator/index.js", () => ({ initTranslators: mocks.initTranslators }));

// Minimal transitive mocks so the real handler can reach handleChatCore
// without touching SQLite or an upstream provider (same shape as the existing
// key-access-handlers test).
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
vi.mock("open-sse/handlers/chatCore.js", () => ({ handleChatCore: mocks.chatCore }));

const route = await import("../../sveltekit/src/routes/v1/chat/completions/+server.ts");

const CORS_HEADERS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-allow-headers": "*",
};

const makeRequest = (content = "hi") => new Request("http://localhost/v1/chat/completions", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ model: "openai/model-b", messages: [{ role: "user", content }] }),
});

const resolveWithSveltekitConfig = (specifier) => {
  const entry = sveltekitConfig.resolve.alias.find(({ find }) =>
    find instanceof RegExp ? find.test(specifier) : specifier === find
  );
  return entry ? specifier.replace(entry.find, entry.replacement) : specifier;
};

beforeEach(() => {
  vi.clearAllMocks();
  state.useRealHandler = false;
  mocks.handleChat.mockImplementation(async () => new Response("ok"));
  mocks.initTranslators.mockImplementation(() => undefined);
  mocks.chatCore.mockReset();
});

afterEach(() => {
  state.useRealHandler = false;
  vi.resetModules();
});

describe("SvelteKit /v1/chat/completions route", () => {
  it("POST forwards the exact Request to handleChat and returns its Response", async () => {
    const request = new Request("http://localhost/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer sk-test" },
      body: JSON.stringify({ model: "gpt-4o", messages: [{ role: "user", content: "hi" }] }),
    });
    const response = new Response("ok", { status: 201, headers: { "X-Upstream": "yes" } });
    mocks.handleChat.mockResolvedValue(response);

    const result = await route.POST({ request });

    expect(mocks.handleChat).toHaveBeenCalledTimes(1);
    expect(mocks.handleChat.mock.calls[0]).toHaveLength(1);
    expect(mocks.handleChat.mock.calls[0][0]).toBe(request);
    expect(result).toBe(response);
  });

  it("OPTIONS returns the same CORS preflight as the Next route", async () => {
    const response = await route.OPTIONS();

    expect(response.status).toBe(200);
    expect(response.body).toBeNull();
    expect(Object.fromEntries(response.headers.entries())).toEqual(CORS_HEADERS);
  });

  it("initializes translators exactly once across two POSTs, before handleChat", async () => {
    vi.resetModules();
    const freshRoute = await import("../../sveltekit/src/routes/v1/chat/completions/+server.ts");

    await freshRoute.POST({ request: makeRequest() });
    await freshRoute.POST({ request: makeRequest() });

    expect(mocks.initTranslators).toHaveBeenCalledTimes(1);
    expect(mocks.handleChat).toHaveBeenCalledTimes(2);
    expect(mocks.initTranslators.mock.invocationCallOrder[0])
      .toBeLessThan(mocks.handleChat.mock.invocationCallOrder[0]);
  });

  it("initializes only once when two first POSTs race", async () => {
    vi.resetModules();
    const concurrentRoute = await import("../../sveltekit/src/routes/v1/chat/completions/+server.ts");
    let release;
    const pendingInit = new Promise((resolve) => { release = resolve; });
    mocks.initTranslators.mockImplementationOnce(() => pendingInit);

    const first = concurrentRoute.POST({ request: makeRequest("one") });
    const second = concurrentRoute.POST({ request: makeRequest("two") });
    await Promise.resolve();

    expect(mocks.initTranslators).toHaveBeenCalledTimes(1);
    release();
    await Promise.all([first, second]);
    expect(mocks.handleChat).toHaveBeenCalledTimes(2);
  });

  it("resolves the delegated modules through sveltekit/vite.config.ts aliases", () => {
    for (const specifier of ["@/sse/handlers/chat.js", "open-sse/translator/index.js"]) {
      const resolved = resolveWithSveltekitConfig(specifier);
      expect(resolved.startsWith(repoRoot)).toBe(true);
      expect(existsSync(resolved)).toBe(true);
    }
  });

  it("boots the real handler and passes Authorization and JSON body through", async () => {
    state.useRealHandler = true;
    vi.doMock("@/sse/handlers/chat.js", async (importOriginal) => importOriginal());
    vi.resetModules();
    const bootRoute = await import("../../sveltekit/src/routes/v1/chat/completions/+server.ts");
    const request = new Request("http://localhost/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer sk-boot",
        "User-Agent": "boot-test",
      },
      body: JSON.stringify({ model: "openai/model-b", messages: [{ role: "user", content: "from-boot" }] }),
    });
    const response = new Response("boot-ok", { status: 202 });
    mocks.chatCore.mockResolvedValue({ success: true, response });

    const result = await bootRoute.POST({ request });

    expect(result).toBe(response);
    expect(mocks.handleChat).not.toHaveBeenCalled();
    expect(mocks.chatCore).toHaveBeenCalledTimes(1);
    const call = mocks.chatCore.mock.calls[0][0];
    expect(call.apiKey).toBe("sk-boot");
    expect(call.body.model).toBe("openai/model-b");
    expect(call.body.messages).toEqual([{ role: "user", content: "from-boot" }]);
  });
});
