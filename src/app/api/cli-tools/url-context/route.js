// Fetch public web/repo context for the AI Library, so a request like
// "install the skill from github.com/owner/repo" reaches the model with the
// README and repo shape instead of just a bare URL.
//
// Owner-only. Every outbound request goes through fetchPublic(), which applies
// the SSRF guard (private IPs, DNS rebinding, redirect re-validation).
//
// POST /api/cli-tools/url-context
//   { urls?: string[], query?: string }
//   → { context: string, sources: string[], note?: string }
//
// `query` is a GitHub repository search fallback (unauthenticated, 60 req/h).
// It is not a general web search: no search provider is assumed to be
// configured, so ask the user for a URL when the repo is not on GitHub.

import { NextResponse } from "next/server";
import { assertPayloadAuth } from "@/lib/auth/payloadAuth";
import { fetchPublic } from "@/shared/utils/ssrfGuard";

export const dynamic = "force-dynamic";

const UA = "9router-ai-library/1.0";
const MAX_TEXT = 6000;
const MAX_README = 4000;

const enc = encodeURIComponent;

function stripHtml(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

async function get(url, accept) {
  const res = await fetchPublic(url, {
    headers: { "user-agent": UA, ...(accept ? { accept } : {}) },
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res;
}

function githubRepo(url) {
  const m = /^https?:\/\/(?:www\.)?github\.com\/([^/\s]+)\/([^/\s#?]+)/i.exec(url);
  return m ? { owner: m[1], repo: m[2].replace(/\.git$/, "") } : null;
}

async function githubContext({ owner, repo }) {
  const api = `https://api.github.com/repos/${enc(owner)}/${enc(repo)}`;
  const meta = await (await get(api, "application/vnd.github+json")).json();
  const lines = [
    `repo: ${meta.full_name}`,
    meta.description ? `description: ${meta.description}` : "",
    meta.topics?.length ? `topics: ${meta.topics.join(", ")}` : "",
    `default_branch: ${meta.default_branch}`,
    `stars: ${meta.stargazers_count ?? 0}`,
  ].filter(Boolean);

  // Top-level names only: enough to spot a `skills/` folder or a single skill.
  try {
    const items = await (await get(`${api}/contents`, "application/vnd.github+json")).json();
    if (Array.isArray(items)) {
      const dirs = items.filter((i) => i.type === "dir").map((i) => `${i.name}/`);
      const files = items.filter((i) => i.type === "file").map((i) => i.name);
      lines.push(`top_level: ${[...dirs, ...files].slice(0, 40).join(", ")}`);
    }
  } catch {
    /* contents optional */
  }

  try {
    const readme = await (
      await get(`${api}/readme`, "application/vnd.github.raw")
    ).text();
    lines.push(`readme:\n${readme.slice(0, MAX_README)}`);
  } catch {
    /* no readme */
  }

  return lines.join("\n");
}

async function pageContext(url) {
  const res = await get(url, "text/html,application/xhtml+xml,text/plain");
  const type = res.headers.get("content-type") || "";
  const raw = await res.text();
  const text = /html/i.test(type) ? stripHtml(raw) : raw.replace(/\s+/g, " ").trim();
  return text.slice(0, MAX_TEXT);
}

export async function POST(req) {
  await assertPayloadAuth(req, (p) => p !== null && p.role === "owner");

  let body;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid JSON body" }, { status: 400 });
  }

  const urls = Array.isArray(body?.urls)
    ? body.urls.filter((u) => typeof u === "string").slice(0, 5)
    : [];
  const query = typeof body?.query === "string" ? body.query.trim() : "";

  const parts = [];
  const sources = [];
  const errors = [];

  for (const raw of urls) {
    let url;
    try {
      url = new URL(raw).toString();
    } catch {
      errors.push(`${raw}: invalid URL`);
      continue;
    }
    const gh = githubRepo(url);
    try {
      const text = gh ? await githubContext(gh) : await pageContext(url);
      parts.push(`### ${url}\n${text}`);
      sources.push(url);
    } catch (e) {
      errors.push(`${url}: ${e.message}`);
    }
  }

  if (!urls.length && query) {
    try {
      const api = `https://api.github.com/search/repositories?q=${enc(query)}&sort=stars&per_page=5`;
      const items = await (await get(api, "application/vnd.github+json")).json();
      const rows = (items.items || []).map(
        (r) => `- ${r.full_name} — ${r.description || "no description"} (${r.stargazers_count}★)`
      );
      if (rows.length) {
        parts.push(`### GitHub search: ${query}\n${rows.join("\n")}`);
        sources.push(`github-search:${query}`);
      }
    } catch (e) {
      errors.push(`search: ${e.message}`);
    }
  }

  return NextResponse.json({
    context: parts.join("\n\n"),
    sources,
    errors,
    note: urls.length
      ? undefined
      : "No URL given — searched GitHub repositories only. General web search needs a configured web-search provider.",
  });
}
