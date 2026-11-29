// SvelteKit /v1/chat/completions route must be a drop-in for the Next route:
// same CORS preflight, same delegation to the real chat handler, same one-time
// translator init. The handler and translator are mocked so the assertions
// cover the route contract, not the gateway internals.
import { describe, it, expect, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({
  handleChat: vi.fn(),
  initTranslators: vi.fn(),
}));

vi.mock("@/sse/handlers/chat.js", () => ({ handleChat: mocks.handleChat }));
vi.mock("open-sse/translator/index.js", () => ({ initTranslators: mocks.initTranslators }));

const route = await import("../../sveltekit/src/routes/v1/chat/completions/+server.ts");

const CORS_HEADERS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-allow-headers": "*",
};

beforeEach(() => vi.clearAllMocks());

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
    const makeRequest = () => new Request("http://localhost/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: "gpt-4o", messages: [] }),
    });
    mocks.handleChat.mockImplementation(async () => new Response("ok"));

    await freshRoute.POST({ request: makeRequest() });
    await freshRoute.POST({ request: makeRequest() });

    expect(mocks.initTranslators).toHaveBeenCalledTimes(1);
    expect(mocks.handleChat).toHaveBeenCalledTimes(2);
    expect(mocks.initTranslators.mock.invocationCallOrder[0])
      .toBeLessThan(mocks.handleChat.mock.invocationCallOrder[0]);
  });
});
