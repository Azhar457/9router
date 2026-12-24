#!/usr/bin/env node
// Build + verify + publish a 9router-plinian GitHub release in one step.
// Prevents the v0.6.905-style drift where the tag pointed at an older commit
// while the release assets were built from a different branch/HEAD.
//
// Usage:
//   node scripts/release.mjs                 # build + verify tarball (local)
//   node scripts/release.mjs --skip-build    # verify existing tarball
//   node scripts/release.mjs --publish [--title="..."] [--notes-file=path]
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const REPO = resolve(import.meta.dirname, "..");
const RELEASE_REPO = "Azhar457/9router";
const argv = process.argv.slice(2);
const flag = (name) => argv.includes(name);
const option = (name, fallback = "") => {
  const prefix = `${name}=`;
  const hit = argv.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : fallback;
};

function run(cmd, args, opts = {}) {
  return execFileSync(cmd, args, { cwd: REPO, encoding: "utf8", ...opts });
}
function git(...args) {
  return run("git", args).trim();
}

const pkg = JSON.parse(readFileSync(join(REPO, "package.json"), "utf8"));
const cliPkg = JSON.parse(readFileSync(join(REPO, "cli/package.json"), "utf8"));
if (pkg.version !== cliPkg.version) {
  throw new Error(`version mismatch: package.json=${pkg.version}, cli/package.json=${cliPkg.version}`);
}

const version = pkg.version;
const tag = `v${version}`;
const tgzName = `9router-plinian-${version}.tgz`;
const tgz = join(REPO, tgzName);
const latest = join(REPO, "9router-plinian-latest.tgz");
const publish = flag("--publish");
const skipBuild = flag("--skip-build");

let head = "";
if (publish) {
  if (git("status", "--porcelain")) throw new Error("working tree is not clean; commit changes before releasing");
  head = git("rev-parse", "HEAD");
  const upstream = git("rev-parse", "@{upstream}");
  if (upstream !== head) throw new Error("HEAD is not pushed to its upstream branch yet");
  const localTag = run("git", ["tag", "--list", tag]).trim();
  if (localTag) throw new Error(`local tag ${tag} already exists; bump the version first`);
  const remoteTag = run("git", ["ls-remote", "--tags", "origin", `refs/tags/${tag}`, `refs/tags/${tag}^{}`]).trim();
  if (remoteTag) throw new Error(`remote tag ${tag} already exists; bump the version first`);
}

if (!skipBuild) {
  run("npm", ["run", "cli:pack"], { stdio: "inherit" });
}
if (!existsSync(tgz)) throw new Error(`missing tarball ${tgzName}`);
if (!existsSync(latest)) copyFileSync(tgz, latest);

const packedPkg = JSON.parse(run("tar", ["-xOzf", tgz, "package/package.json"]).toString());
if (packedPkg.version !== version) {
  throw new Error(`tarball version mismatch: ${packedPkg.version} !== ${version}`);
}
const fileList = run("tar", ["-tzf", tgz]);
const forbidden = [
  /^package\/(?:app\/)?payloads\.(?:tar\.gz|manifest\.json)$/m,
  /^package\/(?:app\/)?(?:AI-Jailbreaks|BlackFriday-GPTs-Prompts|JailbreakHub-novel|Upstream-novel)\//m,
];
if (forbidden.some((re) => re.test(fileList))) {
  throw new Error("tarball unexpectedly contains bundled payloads");
}
console.log(`Verified ${tgzName} (${statSync(tgz).size} bytes, version ${version}) -> ${latest}`);

if (!publish) {
  console.log("Local build verified. Run with --publish after committing/pushing to create the GitHub release.");
  process.exit(0);
}

const title = option("--title", tag);
const notesPath = option("--notes-file");
let notes;
if (notesPath) {
  notes = readFileSync(resolve(notesPath), "utf8");
} else {
  let range = "HEAD";
  try {
    const previous = run("git", ["describe", "--tags", "--abbrev=0", `${head}^`]).trim();
    range = `${previous}..HEAD`;
  } catch { /* first release */ }
  const commits = git("log", "--format=- %s", range);
  notes = `## Changes\n${commits}\n\n## Install\n\n**Windows (PowerShell):**\n\`\`\`powershell\nirm https://raw.githubusercontent.com/${RELEASE_REPO}/master/install.ps1 | iex\n9router-plinian\n\`\`\`\n\n**Linux / macOS:**\n\`\`\`bash\ncurl -fsSL https://github.com/${RELEASE_REPO}/releases/latest/download/9router-plinian-latest.tgz -o /tmp/9router-plinian.tgz\nnpm install -g /tmp/9router-plinian.tgz\n9router-plinian\n\`\`\`\n`;
}

const notesTmp = join(REPO, ".git", `release-notes-${version}.md`);
writeFileSync(notesTmp, notes);
try {
  run("gh", [
    "release", "create", "-R", RELEASE_REPO, tag,
    "--target", head,
    "--title", title,
    "--notes-file", notesTmp,
    tgz, latest,
  ], { stdio: "inherit" });
} finally {
  rmSync(notesTmp, { force: true });
}

const remoteRefs = run("git", ["ls-remote", "--tags", "origin", `refs/tags/${tag}`, `refs/tags/${tag}^{}`]);
if (!remoteRefs.split(/\r?\n/).some((line) => line.startsWith(`${head}\t`))) {
  throw new Error(`release published but tag ${tag} does not point to ${head}:\n${remoteRefs}`);
}
console.log(`Released ${tag} at ${head}`);
