import { OPENAI_BLOCK } from "../schema/index.js";

// Client billing metadata must not become cached system instructions.
export function stripAnthropicBillingHeader(text) {
  if (typeof text !== "string") return "";
  return text.replace(/^x-anthropic-billing-header:[^\n]*(?:\r?\n)?/i, "");
}

// Collapse an OpenAI content-part array: text-only arrays become a plain
// string joined with "\n" (preserves the line structure of Claude block arrays
// and matches the pre-DRY translator behavior), while mixed (multimodal)
// arrays are returned as-is. Cache-aware targets (opts.preserveCacheControl)
// keep blocks carrying a cache marker, otherwise the prompt cache is lost.
export function collapseTextParts(parts, opts = {}) {
  if (!Array.isArray(parts) || parts.length === 0) return parts;
  if (!parts.every(p => p?.type === OPENAI_BLOCK.TEXT && typeof p.text === "string")) return parts;
  if (opts.preserveCacheControl && parts.some(p => p.cache_control)) return parts;
  return parts.map(p => p.text).join("\n");
}
