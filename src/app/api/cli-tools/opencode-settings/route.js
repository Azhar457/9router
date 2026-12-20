"use server";

import { NextResponse } from "next/server";
import { resolveCliApiKey } from "../resolveApiKey.js";
import { ALIAS_TO_ID } from "@/shared/constants/providers";
import { PROVIDER_ID_TO_ALIAS } from "@/shared/constants/models";
import { getThinkingLevels } from "open-sse/providers/thinkingLevels.js";
import { exec } from "child_process";
import { promisify } from "util";
import fs from "fs/promises";
import path from "path";
import os from "os";

const execAsync = promisify(exec);

const getConfigDir = () => path.join(os.homedir(), ".config", "opencode");
const getConfigPath = () => path.join(getConfigDir(), "opencode.json");

const ALIAS_TO_PROVIDER_ID = {
  ...Object.fromEntries(Object.entries(PROVIDER_ID_TO_ALIAS).map(([id, alias]) => [alias, id])),
  ...ALIAS_TO_ID,
};

const OPENCODE_PROVIDER_ID = "9router";
const OPENCODE_V2_PACKAGE = "@opencode/ai/providers/openai-compatible";

// OpenCode V2 represents effort variants as an array of { id, body } entries,
// while V1 used an object keyed by level. Accept both when migrating.
const normalizeVariants = (variants) => {
  if (Array.isArray(variants)) return variants;
  if (variants && typeof variants === "object") {
    return Object.entries(variants).map(([id, value]) => ({
      id,
      body: value && typeof value === "object" && !Array.isArray(value) ? value : { reasoningEffort: id },
    }));
  }
  return null;
};

// opencode "variants" built from the levels 9Router itself offers for a model
// ("alias/model" → same set as the dashboard picker). Returns null when the
// model has no reasoning levels, so nothing is written for it.
const buildEffortVariants = (fullModelId) => {
  const slash = fullModelId.indexOf("/");
  if (slash <= 0) return null;
  const alias = fullModelId.slice(0, slash);
  const levels = getThinkingLevels(ALIAS_TO_PROVIDER_ID[alias] || alias, fullModelId.slice(slash + 1));
  if (!Array.isArray(levels) || levels.length === 0) return null;
  return levels.map((level) => ({ id: level, body: { reasoningEffort: level } }));
};

const buildModelEntry = (model, existingModel) => {
  const entry = { ...(existingModel || {}) };
  delete entry.modalities;
  entry.name = model;
  entry.capabilities = { input: ["text", "image"], output: ["text"] };
  const variants = normalizeVariants(existingModel?.variants) || buildEffortVariants(model);
  if (variants) entry.variants = variants;
  else delete entry.variants;
  return entry;
};

// OpenCode V2 moves the provider under `providers` and swaps npm/options for
// package/settings. `canonical: "openai"` lets the openai-compatible package
// resolve credentials the same way it does for the built-in OpenAI provider.
const migrateProviderToV2 = (existingProvider) => {
  const settings = { ...(existingProvider.settings || {}) };
  const options = existingProvider.options || {};
  if (!settings.baseURL && options.baseURL) settings.baseURL = options.baseURL;
  if (!settings.apiKey && options.apiKey) settings.apiKey = options.apiKey;

  const models = {};
  for (const [name, model] of Object.entries(existingProvider.models || {})) {
    models[name] = buildModelEntry(name, model);
  }

  const migrated = {
    ...existingProvider,
    name: existingProvider.name || "9router",
    canonical: existingProvider.canonical || "openai",
    package: existingProvider.package || OPENCODE_V2_PACKAGE,
    settings,
    models,
  };
  delete migrated.npm;
  delete migrated.options;
  if (existingProvider.env) migrated.env = existingProvider.env;
  return migrated;
};

const getOpencodeProvider = (config) => {
  if (config?.providers?.[OPENCODE_PROVIDER_ID]) {
    return { container: "providers", provider: config.providers[OPENCODE_PROVIDER_ID], v2: true };
  }
  if (config?.provider?.[OPENCODE_PROVIDER_ID]) {
    return { container: "provider", provider: config.provider[OPENCODE_PROVIDER_ID], v2: false };
  }
  return null;
};

// Check if opencode CLI is installed (via which/where or config file exists)
const checkOpenCodeInstalled = async () => {
  try {
    const isWindows = os.platform() === "win32";
    const command = isWindows ? "where opencode" : "which opencode";
    const env = isWindows
      ? { ...process.env, PATH: `${process.env.APPDATA}\\npm;${process.env.PATH}` }
      : process.env;
    await execAsync(command, { windowsHide: true, env });
    return true;
  } catch {
    try {
      await fs.access(getConfigPath());
      return true;
    } catch {
      return false;
    }
  }
};

const readConfig = async () => {
  try {
    const content = await fs.readFile(getConfigPath(), "utf-8");
    // opencode config files may use JSONC format (trailing commas, comments).
    // Strip trailing commas before parsing to avoid SyntaxError on valid JSONC.
    const stripped = content.replace(/,(\s*[}\]])/g, "$1");
    return JSON.parse(stripped);
  } catch (error) {
    if (error.code === "ENOENT") return null;
    // If the config file exists but is unparseable (corrupted, exotic JSONC),
    // treat it as "no config" rather than throwing a 500 that the UI
    // misinterprets as "opencode not installed".
    return null;
  }
};

const has9RouterConfig = (config) => !!getOpencodeProvider(config);

// GET - Check opencode CLI and read current settings
export async function GET() {
  try {
    const isInstalled = await checkOpenCodeInstalled();

    if (!isInstalled) {
      return NextResponse.json({
        installed: false,
        config: null,
        message: "OpenCode CLI is not installed",
      });
    }

    const config = await readConfig();
    const providerConfig = getOpencodeProvider(config)?.provider;
    const modelMap = providerConfig?.models || {};
    const baseURL = providerConfig?.settings?.baseURL || providerConfig?.options?.baseURL || null;

    return NextResponse.json({
      installed: true,
      config,
      has9Router: has9RouterConfig(config),
      configPath: getConfigPath(),
        opencode: {
          models: Object.keys(modelMap),
          activeModel: config?.model?.startsWith("9router/") ? config.model.replace(/^9router\//, "") : null,
          baseURL,
        },
    });
  } catch (error) {
    console.log("Error checking opencode settings:", error);
    return NextResponse.json({ error: "Failed to check opencode settings" }, { status: 500 });
  }
}

// POST - Apply 9Router as an OpenAI-compatible provider (OpenCode V2, multi-model)
export async function POST(request) {
  try {
    const { baseUrl, apiKey, model, models, activeModel, subagentModel } = await request.json();

    // Accept either `model` (string, legacy) or `models` (array of strings)
    const modelsArray = Array.isArray(models) ? models.slice() : (typeof model === "string" ? [model] : []);

    if (!baseUrl || modelsArray.length === 0) {
      return NextResponse.json({ error: "baseUrl and at least one model are required" }, { status: 400 });
    }

    const configDir = getConfigDir();
    const configPath = getConfigPath();

    await fs.mkdir(configDir, { recursive: true });

    // Read existing config or start fresh (JSONC-safe)
    const config = (await readConfig()) || {};

    const normalizedBaseUrl = baseUrl.endsWith("/v1") ? baseUrl : `${baseUrl}/v1`;
    const keyToUse = await resolveCliApiKey(apiKey);
    const effectiveSubagentModel = subagentModel || modelsArray[0];

    // Preserve any existing 9router provider entry (V1 or V2) and its models.
    const provider = migrateProviderToV2(getOpencodeProvider(config)?.provider || {});

    // Merge settings (overwrite baseURL/apiKey)
    provider.settings = {
      ...(provider.settings || {}),
      baseURL: normalizedBaseUrl,
      apiKey: keyToUse
    };

    // Ensure models map exists
    provider.models = provider.models || {};

    // Add or update entries for all requested models
    for (const m of modelsArray) {
      if (!m || typeof m !== "string") continue;
      // Keep variants the user already tuned; only generate them when absent.
      provider.models[m] = buildModelEntry(m, provider.models[m]);
    }

    // Save merged provider under the V2 `providers` key
    config.providers = config.providers || {};
    config.providers[OPENCODE_PROVIDER_ID] = provider;

    // Migrate away from the deprecated singular `provider` key.
    if (config.provider && typeof config.provider === "object") {
      delete config.provider[OPENCODE_PROVIDER_ID];
      if (Object.keys(config.provider).length === 0) delete config.provider;
    }

    // Set the active model: prefer explicit activeModel, else first of modelsArray
    // If activeModel is explicitly empty string, clear the model
    if (activeModel === "") {
      config.model = "";
    } else {
      const finalActive = activeModel || modelsArray[0];
      if (finalActive) {
        config.model = `9router/${finalActive}`;
      }
    }

    // Add subagent configuration
    if (!config.agent) config.agent = {};
    config.agent.explorer = {
      description: "Fast explorer subagent for codebase exploration",
      mode: "subagent",
      model: `9router/${effectiveSubagentModel}`,
    };

    await fs.writeFile(configPath, JSON.stringify(config, null, 2));

    return NextResponse.json({
      success: true,
      message: "OpenCode settings applied successfully!",
      configPath,
    });
  } catch (error) {
    console.log("Error applying opencode settings:", error);
    return NextResponse.json({ error: "Failed to apply settings" }, { status: 500 });
  }
}

// PATCH - Update specific settings (e.g., clear active model)
export async function PATCH(request) {
  try {
    const { clearActiveModel } = await request.json();
    const configPath = getConfigPath();

    let config = {};
    try {
      const existing = await fs.readFile(configPath, "utf-8");
      config = JSON.parse(existing.replace(/,(\s*[}\]])/g, "$1"));
    } catch (error) {
      if (error.code === "ENOENT") {
        return NextResponse.json({ success: true, message: "No config file found" });
      }
      throw error;
    }

    if (clearActiveModel === true) {
      // Clear active model but keep models in the list
      if (config.model?.startsWith("9router/")) {
        config.model = "";
      }
    }

    await fs.writeFile(configPath, JSON.stringify(config, null, 2));

    return NextResponse.json({
      success: true,
      message: "Settings updated",
    });
  } catch (error) {
    console.log("Error patching opencode settings:", error);
    return NextResponse.json({ error: "Failed to patch settings" }, { status: 500 });
  }
}

const removeOpencodeProvider = (config, modelToRemove) => {
  const containers = [config.providers, config.provider].filter(Boolean);
  const provider = containers.map((c) => c[OPENCODE_PROVIDER_ID]).find(Boolean);
  if (!provider) return;

  if (modelToRemove && provider.models) {
    delete provider.models[modelToRemove];
    if (Object.keys(provider.models).length > 0) {
      if (config.model === `9router/${modelToRemove}`) {
        // If removed model was active, switch to first remaining model
        const remainingModels = Object.keys(provider.models);
        config.model = `9router/${remainingModels[0]}`;
      }
      return;
    }
  }

  for (const container of containers) delete container[OPENCODE_PROVIDER_ID];
  if (config.model?.startsWith("9router/")) delete config.model;
};

// DELETE - Remove 9Router provider or specific models from config
export async function DELETE(request) {
  try {
    const { searchParams } = new URL(request.url);
    const modelToRemove = searchParams.get("model");
    const configPath = getConfigPath();

    let config = {};
    try {
      const existing = await fs.readFile(configPath, "utf-8");
      config = JSON.parse(existing.replace(/,(\s*[}\]])/g, "$1"));
    } catch (error) {
      if (error.code === "ENOENT") {
        return NextResponse.json({ success: true, message: "No config file to reset" });
      }
      throw error;
    }

    // Remove the provider (and optionally one model) from V2 and V1 shapes
    removeOpencodeProvider(config, modelToRemove);

    // Clean up containers left empty by the removal
    if (config.provider && Object.keys(config.provider).length === 0) delete config.provider;
    if (config.providers && Object.keys(config.providers).length === 0) delete config.providers;

    // Remove subagent configuration
    if (config.agent?.explorer?.model?.startsWith("9router/")) {
      delete config.agent.explorer;
      // Clean up empty agent object
      if (Object.keys(config.agent).length === 0) delete config.agent;
    }

    await fs.writeFile(configPath, JSON.stringify(config, null, 2));

    return NextResponse.json({
      success: true,
      message: modelToRemove ? `Model "${modelToRemove}" removed` : "9Router settings removed from OpenCode",
    });
  } catch (error) {
    console.log("Error resetting opencode settings:", error);
    return NextResponse.json({ error: "Failed to reset opencode settings" }, { status: 500 });
  }
}
