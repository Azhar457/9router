// Import a skill repository from its official GitHub source, or from a local folder.
//
// Two modes:
//   ?repo=<id|owner/name|github-url> → clone a featured repo, or any public
//                     GitHub repo by owner/name (slug is strictly validated and
//                     the clone target stays inside the skills root)
//   ?source=<path>  → read skills from a local folder (any agent's skill dir, a custom
//                     location, a USB drive) and link them into the router's root
//
// Cross-platform: every path goes through path.join with a homedir() base or an
// explicit user-supplied path; on Windows the zip fallback uses Expand-Archive, on
// POSIX `unzip`, and as a last resort `python3 -m zipfile`. No absolute path is baked
// in, so a fresh checkout on Windows/macOS/Linux behaves the same.

import { NextResponse } from "next/server";
import { assertPayloadAuth } from "@/lib/auth/payloadAuth";
import { execSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, dirname, basename } from "node:path";
import { homedir } from "node:os";
import { FEATURED_REPOS, invalidateSkillRouterCache } from "open-sse/skills/skillRouterRegistry";
import { parseRepoSlug } from "@/shared/utils/skillRepoSlug";

export const dynamic = "force-dynamic";

const GIT_RE = /^[a-zA-Z0-9][\w@:/.-]*$/;

function defaultSkillRoot() {
  const override = process.env["9ROUTER_SKILL_DIR"];
  if (override) return override;
  return join(homedir(), ".agents", "skills");
}

function isWindows() {
  return process.platform === "win32";
}

function runGit(args, opts = {}) {
  return execSync(`git ${args.split(" ").join(" ")}`, {
    stdio: ["ignore", "pipe", "pipe"],
    timeout: opts.timeout || 120000,
    ...opts,
  }).toString();
}

// Count SKILL.md files under a directory (best-effort, used for the import summary).
function countSkills(dir, depth = 0) {
  if (depth > 5) return 0;
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return 0;
  }
  // The repo root can itself be a skill (SKILL.md at top level).
  let n = depth === 0 && existsSync(join(dir, "SKILL.md")) ? 1 : 0;
  for (const e of entries) {
    if (!e.isDirectory()) continue;
    if (e.name.startsWith(".") || e.name === "node_modules") continue;
    const p = join(dir, e.name);
    if (existsSync(join(p, "SKILL.md"))) n += 1;
    n += countSkills(p, depth + 1);
  }
  return n;
}

// Link every skill directory under `srcDir` into `targetRoot`. Each skill is a
// symlink (POSIX) or a directory copy (Windows, where symlink creation needs admin
// or Developer Mode). Existing entries are left alone — re-importing is safe.
function linkSkills(srcDir, targetRoot) {
  const out = { linked: 0, skipped: 0, errors: [] };
  mkdirSync(targetRoot, { recursive: true });
  let entries;
  try {
    entries = readdirSync(srcDir, { withFileTypes: true });
  } catch (e) {
    out.errors.push(`read ${srcDir}: ${e.message}`);
    return out;
  }
  for (const e of entries) {
    if (!e.isDirectory()) continue;
    if (e.name.startsWith(".") || e.name === "node_modules") continue;
    const src = join(srcDir, e.name);
    if (!existsSync(join(src, "SKILL.md"))) continue;
    const dest = join(targetRoot, e.name);
    if (existsSync(dest)) {
      out.skipped += 1;
      continue;
    }
    try {
      if (isWindows()) {
        // Windows: copy (symlink needs elevation). Cheap for skill-sized dirs.
        execSync(`xcopy "${src}" "${dest}" /E /I /Y`, { stdio: "ignore" });
      } else {
        execSync(`ln -s "${src}" "${dest}"`, { stdio: "ignore" });
      }
      out.linked += 1;
    } catch (err) {
      out.errors.push(`${e.name}: ${err.message}`);
    }
  }
  return out;
}

async function gitImport(repo, targetDir) {
  try {
    mkdirSync(dirname(targetDir), { recursive: true });
    if (existsSync(targetDir)) {
      runGit(`-C "${targetDir}" pull --ff-only`, { timeout: 60000 });
      return "updated";
    }
    runGit(`clone --depth 1 https://github.com/${repo.repo}.git "${targetDir}"`);
    return "cloned";
  } catch (e) {
    if (e.message && /command not found|ENOENT/i.test(e.message)) {
      return archiveImport(repo, targetDir);
    }
    throw e;
  }
}

async function archiveImport(repo, targetDir) {
  const url = `https://github.com/${repo.repo}/archive/refs/heads/main.zip`;
  const res = await fetch(url, { signal: AbortSignal.timeout(120000) });
  if (!res.ok) throw new Error(`GitHub archive HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  const tmp = targetDir + ".zip.tmp";
  const { writeFileSync } = await import("node:fs");
  writeFileSync(tmp, buf);
  try {
    mkdirSync(dirname(targetDir), { recursive: true });
    if (isWindows()) {
      const { execFileSync } = await import("node:child_process");
      execFileSync("powershell", [
        "-NoProfile",
        "-Command",
        `Expand-Archive -LiteralPath '${tmp}' -DestinationPath '${dirname(targetDir)}' -Force`,
      ]);
    } else {
      execFileSync("unzip", ["-q", tmp, "-d", dirname(targetDir)]);
    }
  } catch {
    const { execFileSync } = await import("node:child_process");
    try {
      execFileSync("python3", ["-m", "zipfile", "-e", tmp, dirname(targetDir)]);
    } catch {
      throw new Error("No unzip tool available (need `unzip`, `powershell` or `python3`)");
    }
  }
  const { rmSync } = await import("node:fs");
  rmSync(tmp, { force: true });
  const { renameSync } = await import("node:fs");
  const extractName = `${repo.repo.split("/")[0]}-${repo.repo.split("/")[1]}-main`;
  const extracted = join(dirname(targetDir), extractName);
  if (extracted !== targetDir && existsSync(extracted)) {
    if (existsSync(targetDir)) rmSync(targetDir, { recursive: true, force: true });
    renameSync(extracted, targetDir);
  }
  return "cloned";
}

export async function GET(req) {
  await assertPayloadAuth(req, (p) => p !== null && p.role === "owner");
  const url = req.nextUrl;

  // Local-folder mode: ?source=<path> — read skills from any folder and link them
  // into the router's root. This is the "select folder from which agent" path.
  const source = url.searchParams.get("source");
  if (source) {
    const abs = isWindows() ? source : join(homedir(), source.replace(/^~/, ""));
    if (!existsSync(abs) || !statSync(abs).isDirectory()) {
      return NextResponse.json({ ok: false, error: `Not a directory: ${abs}` }, { status: 400 });
    }
    const root = defaultSkillRoot();
    const target = join(root, basename(abs));
    const res = linkSkills(abs, target);
    invalidateSkillRouterCache();
    return NextResponse.json({
      ok: res.errors.length === 0,
      mode: "source",
      source: abs,
      path: target,
      skillsImported: res.linked,
      skipped: res.skipped,
      errors: res.errors,
      next: `Skills under ${target} will appear in the router on the next index read.`,
    });
  }

  // Remote mode: ?repo=<id> — one of the featured repos. ?repo=all imports every
  // featured repo in sequence. The dashboard no longer calls this (it hands the
  // user a copy-paste install prompt instead); the endpoint stays for API callers.
  const repoId = url.searchParams.get("repo");
  if (repoId === "all") {
    const results = [];
    for (const r of FEATURED_REPOS) {
      const targetDir = join(root, r.repo.split("/")[1]);
      try {
        let mode;
        try {
          mode = await gitImport(r, targetDir);
        } catch {
          mode = await archiveImport(r, targetDir);
        }
        results.push({ repo: r.id, mode, skillsImported: countSkills(targetDir), ok: true });
      } catch (e) {
        results.push({ repo: r.id, ok: false, error: e.message });
      }
    }
    const okCount = results.filter((r) => r.ok).length;
    return NextResponse.json({
      ok: okCount === FEATURED_REPOS.length,
      repo: "all",
      results,
      imported: okCount,
      total: FEATURED_REPOS.length,
    });
  }
  const repo = FEATURED_REPOS.find((r) => r.id === repoId);
  const custom = repo ? null : parseRepoSlug(repoId);
  if (!repo && !custom) {
    return NextResponse.json(
      {
        error: `Unknown repo "${repoId}". Use a featured id (${FEATURED_REPOS.map((r) => r.id).join(", ")}) or owner/name.`,
      },
      { status: 400 }
    );
  }
  const target = repo || {
    id: custom.repo,
    repo: custom.repo,
    url: `https://github.com/${custom.repo}`,
  };
  if (!GIT_RE.test(target.repo)) {
    return NextResponse.json({ error: "Repo identifier failed validation." }, { status: 400 });
  }

  const root = defaultSkillRoot();
  const targetDir = join(root, target.repo.split("/")[1]);
  let mode;
  try {
    mode = await gitImport(target, targetDir);
  } catch (e) {
    try {
      mode = await archiveImport(target, targetDir);
    } catch (archiveErr) {
      return NextResponse.json(
        {
          ok: false,
          repo: target.id,
          error: `git: ${e.message} | archive: ${archiveErr.message}`,
        },
        { status: 502 }
      );
    }
  }

  const skillsImported = countSkills(targetDir);
  invalidateSkillRouterCache();
  return NextResponse.json({
    ok: true,
    repo: target.id,
    mode,
    path: targetDir,
    url: target.url,
    skillsImported,
    next: `Skills under ${targetDir} will appear in the router on the next index read.`,
  });
}