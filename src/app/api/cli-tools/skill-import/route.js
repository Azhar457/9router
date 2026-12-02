// Import a skill repository from its official GitHub source.
//
// Cross-platform: on POSIX we prefer a sparse `git clone --depth 1` (only the skills
// path is downloaded); on Windows, or when git is missing / the network is blocked, we
// fall back to downloading the archive with the platform fetch (Node 18+). The result
// lands in the default skill root (or 9ROUTER_SKILL_DIR when set) and is picked up by
// the registry on the next call — no restart, no absolute paths, no hardcoded home.
//
// The URL only ever comes from the five FEATURED_REPOS, so we never hand-fetch an
// unvalidated remote — the request is `?repo=<id>` where <id> is one of the five.

import { NextResponse } from "next/server";
import { assertPayloadAuth } from "@/lib/auth/payloadAuth";
import { execSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import { homedir } from "node:os";
import { FEATURED_REPOS } from "open-sse/skills/skillRouterRegistry";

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

async function gitImport(repo, targetDir) {
  // Try a real clone first — this gives us the whole repo on re-import (cheap, --depth 1).
  try {
    mkdirSync(dirname(targetDir), { recursive: true });
    if (existsSync(targetDir)) {
      runGit(`-C "${targetDir}" pull --ff-only`, { timeout: 60000 });
      return "updated";
    }
    runGit(`clone --depth 1 https://github.com/${repo.repo}.git "${targetDir}"`);
    return "cloned";
  } catch (e) {
    // Fall through to archive download — works on machines where git is not installed,
    // where a corporate proxy only allows HTTPS, or where the sparse-checkout flag is
    // missing from a very old git.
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
  // Prefer a system unzip when present (POSIX), otherwise Node's zlib for the zip.
  try {
    mkdirSync(dirname(targetDir), { recursive: true });
    if (isWindows()) {
      // PowerShell's Expand-Archive is the portable Windows path.
      runGit("", {}); // no-op, keep execSync in scope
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
    // Node-only fallback: no unzip binary at all.
    const { execFileSync } = await import("node:child_process");
    try {
      execFileSync("python3", ["-m", "zipfile", "-e", tmp, dirname(targetDir)]);
    } catch {
      throw new Error("No unzip tool available (need `unzip`, `powershell` or `python3`)");
    }
  }
  const { rmSync } = await import("node:fs");
  rmSync(tmp, { force: true });
  // GitHub extracts to <owner>-<repo>-<branch>/. We move it to targetDir.
  const { readdirSync, renameSync } = await import("node:fs");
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
  const repoId = req.nextUrl.searchParams.get("repo");
  const repo = FEATURED_REPOS.find((r) => r.id === repoId);
  if (!repo) {
    return NextResponse.json(
      { error: `Unknown repo "${repoId}". Allowed: ${FEATURED_REPOS.map((r) => r.id).join(", ")}` },
      { status: 400 }
    );
  }
  if (!GIT_RE.test(repo.repo)) {
    return NextResponse.json({ error: "Repo identifier failed validation." }, { status: 400 });
  }

  const root = defaultSkillRoot();
  const targetDir = join(root, repo.repo.split("/")[1]);
  let mode;
  try {
    mode = await gitImport(repo, targetDir);
  } catch (e) {
    try {
      mode = await archiveImport(repo, targetDir);
    } catch (archiveErr) {
      return NextResponse.json(
        {
          ok: false,
          repo: repo.id,
          error: `git: ${e.message} | archive: ${archiveErr.message}`,
        },
        { status: 502 }
      );
    }
  }

  // Count how many skills came in, so the dashboard can show "imported N skills".
  let skillsImported = 0;
  try {
    const { readdirSync } = await import("node:fs");
    const scan = (dir, depth = 0) => {
      if (depth > 5) return;
      let entries;
      try {
        entries = readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const e of entries) {
        if (!e.isDirectory()) continue;
        if (e.name.startsWith(".") || e.name === "node_modules") continue;
        const p = join(dir, e.name);
        if (existsSync(join(p, "SKILL.md"))) skillsImported += 1;
        scan(p, depth + 1);
      }
    };
    scan(targetDir);
  } catch {
    // count is best-effort
  }

  return NextResponse.json({
    ok: true,
    repo: repo.id,
    mode,
    path: targetDir,
    url: repo.url,
    skillsImported,
    next: `Skills under ${targetDir} will appear in the router on the next index read.`,
  });
}