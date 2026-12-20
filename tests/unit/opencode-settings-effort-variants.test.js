import { describe, expect, it, vi } from "vitest";
import { getThinkingLevels } from "../../open-sse/providers/thinkingLevels.js";

const fsMock = vi.hoisted(() => ({
  store: null,
  readFile: vi.fn(async () => {
    if (fsMock.store === null) throw Object.assign(new Error("ENOENT"), { code: "ENOENT" });
    return fsMock.store;
  }),
  writeFile: vi.fn(async (_p, content) => { fsMock.store = content; }),
  mkdir: vi.fn(async () => {}),
  access: vi.fn(async () => {}),
}));

vi.mock("fs/promises", () => ({ default: fsMock, ...fsMock }));
vi.mock("../../src/app/api/cli-tools/resolveApiKey.js", () => ({
  resolveCliApiKey: vi.fn(async () => "test-key"),
}));

const { POST, DELETE } = await import("../../src/app/api/cli-tools/opencode-settings/route.js");

const post = (body) => POST({ json: async () => body });
const del = (model) => DELETE({ url: `http://localhost/api/cli-tools/opencode-settings?model=${encodeURIComponent(model)}` });
const readConfig = () => JSON.parse(fsMock.store);
const written = () => readConfig().providers["9router"].models;

describe("opencode-settings POST effort variants (OpenCode V2)", () => {
  it("writes a V2 provider with capabilities and variant entries", async () => {
    fsMock.store = null;
    await post({ baseUrl: "http://localhost:20128", models: ["cc/claude-haiku-5-5"] });

    const provider = readConfig().providers["9router"];
    expect(provider.package).toBe("@opencode/ai/providers/openai-compatible");
    expect(provider.canonical).toBe("openai");
    expect(provider.settings.baseURL).toBe("http://localhost:20128/v1");
    expect(provider.settings.apiKey).toBe("test-key");

    const levels = getThinkingLevels("claude", "claude-haiku-5-5");
    const entry = written()["cc/claude-haiku-5-5"];
    expect(entry.capabilities).toEqual({ input: ["text", "image"], output: ["text"] });
    expect(entry.variants).toEqual(levels.map((level) => ({ id: level, body: { reasoningEffort: level } })));
  });

  it("migrates a V1 provider and keeps customized variants", async () => {
    const custom = { low: { reasoningEffort: "low" } };
    fsMock.store = JSON.stringify({
      provider: {
        "9router": {
          npm: "@ai-sdk/openai-compatible",
          options: { baseURL: "http://old:20128/v1", apiKey: "old" },
          models: { "cc/claude-haiku-5-5": { name: "x", variants: custom } },
        },
      },
      model: "9router/cc/claude-haiku-5-5",
    });

    await post({ baseUrl: "http://localhost:20128", models: ["cc/claude-haiku-5-5"] });

    const config = readConfig();
    expect(config.provider).toBeUndefined();
    const provider = config.providers["9router"];
    expect(provider.settings.baseURL).toBe("http://localhost:20128/v1");
    expect(provider.settings.apiKey).toBe("test-key");
    expect(provider.models["cc/claude-haiku-5-5"].variants).toEqual([
      { id: "low", body: { reasoningEffort: "low" } },
    ]);
    expect(config.model).toBe("9router/cc/claude-haiku-5-5");
  });

  it("updates an existing V2 provider without dropping extra settings or variants", async () => {
    fsMock.store = JSON.stringify({
      providers: {
        "9router": {
          name: "9router",
          canonical: "openai",
          package: "@opencode/ai/providers/openai-compatible",
          settings: {
            baseURL: "http://old:20128/v1",
            apiKey: "old",
            headers: { "X-Test": "1" },
          },
          models: {
            "cc/claude-haiku-5-5": {
              name: "old",
              capabilities: { input: ["text", "image"], output: ["text"] },
              variants: [{ id: "high", body: { reasoningEffort: "high" } }],
            },
          },
        },
      },
      model: "9router/cc/claude-haiku-5-5",
    });

    await post({ baseUrl: "http://localhost:20128", models: ["cc/claude-haiku-5-5"] });

    const provider = readConfig().providers["9router"];
    expect(provider.settings.headers).toEqual({ "X-Test": "1" });
    expect(provider.models["cc/claude-haiku-5-5"].variants).toEqual([
      { id: "high", body: { reasoningEffort: "high" } },
    ]);
    expect(readConfig().model).toBe("9router/cc/claude-haiku-5-5");
  });

  it("removes a V2 model and falls back to the first remaining model", async () => {
    fsMock.store = JSON.stringify({
      providers: { "9router": { settings: {}, models: { a: {}, b: {} } } },
      model: "9router/b",
    });

    await del("b");

    const config = readConfig();
    expect(Object.keys(config.providers["9router"].models)).toEqual(["a"]);
    expect(config.model).toBe("9router/a");
  });
});
