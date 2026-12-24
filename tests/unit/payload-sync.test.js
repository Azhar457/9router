// Unit tests for cli/hooks/etlPayloads.js — payloads are no longer bundled in
// the npm package; they auto-sync from the 9router-payloads GitHub tarball and
// must be manifest-verified before copying into <DATA_DIR>/payloads.
import { createRequire } from "node:module";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { afterEach, describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const payloads = require("../../cli/hooks/etlPayloads.js");

const temps = [];
function tmpDir(prefix = "9r-payload-sync-test-") {
  const d = mkdtempSync(path.join(tmpdir(), prefix));
  temps.push(d);
  return d;
}

afterEach(() => {
  while (temps.length) {
    try { rmSync(temps.pop(), { recursive: true, force: true }); } catch { /* ignore */ }
  }
});

function fixtureRepo() {
  const root = tmpDir("9r-payload-fixture-");
  const repo = path.join(root, "repo");
  const entries = [];
  for (const coll of payloads.COLLECTIONS) {
    const rel = `${coll}/sample.txt`;
    const abs = path.join(repo, ...rel.split("/"));
    mkdirSync(path.dirname(abs), { recursive: true });
    const text = `payload from ${coll}\n`;
    writeFileSync(abs, text);
    entries.push({
      path: rel,
      bytes: Buffer.byteLength(text),
      sha256: payloads.sha256(Buffer.from(text)),
    });
  }
  writeFileSync(path.join(repo, "manifest.json"), JSON.stringify(entries));
  return { root, repo, entries };
}

function makeTarball(repo, root) {
  // Wrap files in a top-level folder like codeload's tarball so the
  // --strip-components=1 extraction path is exercised.
  const stage = path.join(root, "stage");
  const wrapped = path.join(stage, "9router-payloads-main");
  mkdirSync(wrapped, { recursive: true });
  for (const entry of ["manifest.json", ...payloads.COLLECTIONS]) {
    execFileSync("cp", ["-R", path.join(repo, entry), path.join(wrapped, entry)]);
  }
  const out = path.join(root, "payloads.tar.gz");
  execFileSync("tar", ["-czf", out, "-C", stage, "9router-payloads-main"]);
  return out;
}

const fakeResponse = (file) => async () => {
  const buf = readFileSync(file);
  return {
    ok: true,
    status: 200,
    arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
  };
};

describe("payload auto-sync", () => {
  it("verifyExtractedDir rejects checksum mismatch, missing file and unsafe path", () => {
    const { repo } = fixtureRepo();
    expect(payloads.verifyExtractedDir(repo)).toHaveLength(payloads.COLLECTIONS.length);

    const badHash = tmpDir();
    writeFileSync(path.join(badHash, "a.txt"), "tampered");
    writeFileSync(path.join(badHash, "manifest.json"), JSON.stringify([
      { path: "a.txt", sha256: "0".repeat(64) },
    ]));
    expect(() => payloads.verifyExtractedDir(badHash)).toThrow(/checksum mismatch/);

    writeFileSync(path.join(badHash, "manifest.json"), JSON.stringify([
      { path: "../escape.txt", sha256: "a".repeat(64) },
    ]));
    expect(() => payloads.verifyExtractedDir(badHash)).toThrow(/unsafe manifest path/);

    writeFileSync(path.join(badHash, "manifest.json"), JSON.stringify([
      { path: "missing.txt", sha256: "a".repeat(64) },
    ]));
    expect(() => payloads.verifyExtractedDir(badHash)).toThrow(/missing file/);
  });

  it("ensurePayloads downloads from remote, verifies manifest, writes marker + full set", async () => {
    const { root, repo } = fixtureRepo();
    const tarGz = makeTarball(repo, root);
    const dataDir = tmpDir();
    let calls = 0;
    const fetchImpl = async (url) => {
      calls++;
      expect(url).toContain("9router-payloads");
      return fakeResponse(tarGz)();
    };

    const res = await payloads.ensurePayloads({
      silent: true,
      dataDir,
      env: {},
      fetchImpl,
      timeoutMs: 2000,
    });
    expect(res.ok).toBe(true);
    expect(calls).toBe(1);
    const target = path.join(dataDir, "payloads");
    expect(res.target).toBe(target);
    expect(existsSync(path.join(target, ".9router-jailbreak-dir"))).toBe(true);
    expect(readFileSync(path.join(target, ".9router-jailbreak-dir"), "utf8").trim()).toBe(target);
    expect(payloads.isPayloadsComplete(target)).toBe(true);
    for (const coll of payloads.COLLECTIONS) {
      expect(existsSync(path.join(target, coll, "sample.txt"))).toBe(true);
    }

    // Complete target short-circuits — no second network call.
    const second = await payloads.ensurePayloads({
      silent: true,
      dataDir,
      env: {},
      fetchImpl: async () => { throw new Error("should not fetch"); },
    });
    expect(second).toMatchObject({ ok: true, source: "existing" });
    expect(calls).toBe(1);
  });

  it("accepts ETL-style archives with collections at the root", async () => {
    const { root, repo } = fixtureRepo();
    const tarGz = path.join(root, "root-payloads.tar.gz");
    execFileSync("tar", [
      "-czf", tarGz, "-C", repo, "manifest.json", ...payloads.COLLECTIONS,
    ]);
    const dataDir = tmpDir();
    const res = await payloads.ensurePayloads({
      silent: true,
      dataDir,
      env: {},
      timeoutMs: 2000,
      fetchImpl: fakeResponse(tarGz),
    });
    expect(res.ok).toBe(true);
    expect(res.total).toBe(payloads.COLLECTIONS.length);
    expect(payloads.isPayloadsComplete(path.join(dataDir, "payloads"))).toBe(true);
  });

  it("ensurePayloads fails open on bad checksum and does not clobber an existing target", async () => {
    const dataDir = tmpDir();
    const target = path.join(dataDir, "payloads");
    mkdirSync(target, { recursive: true });
    writeFileSync(path.join(target, "old.txt"), "still here");

    const res = await payloads.ensurePayloads({
      silent: true,
      dataDir,
      env: {},
      timeoutMs: 2000,
      fetchImpl: async () => {
        const stage = tmpDir();
        const wrapped = path.join(stage, "9router-payloads-main");
        mkdirSync(wrapped, { recursive: true });
        writeFileSync(path.join(wrapped, "x.txt"), "tampered");
        writeFileSync(path.join(wrapped, "manifest.json"), JSON.stringify([
          { path: "x.txt", sha256: "f".repeat(64) },
        ]));
        const tarPath = path.join(stage, "bad.tar.gz");
        execFileSync("tar", ["-czf", tarPath, "-C", stage, "9router-payloads-main"]);
        return fakeResponse(tarPath)();
      },
    });
    expect(res.ok).toBe(false);
    expect(existsSync(path.join(target, "old.txt"))).toBe(true);
  });

  it("syncFromVerifiedDir rewrites changed files and prunes stale ones", () => {
    const { repo } = fixtureRepo();
    const manifest = payloads.verifyExtractedDir(repo);
    const target = tmpDir();
    writeFileSync(path.join(target, "stale.txt"), "stale");
    const first = payloads.syncFromVerifiedDir(repo, target, manifest, "test");
    expect(first.written).toBe(manifest.length);
    expect(first.pruned).toBe(1);
    expect(existsSync(path.join(target, "stale.txt"))).toBe(false);
    expect(existsSync(path.join(target, ".payloads-source.json"))).toBe(true);

    const second = payloads.syncFromVerifiedDir(repo, target, manifest, "test");
    expect(second.written).toBe(0);
    expect(second.unchanged).toBe(manifest.length);
  });

  it("syncFromVerifiedDir is atomic: a bad source leaves the existing target intact", () => {
    const { repo } = fixtureRepo();
    const manifest = payloads.verifyExtractedDir(repo);
    const target = tmpDir();
    writeFileSync(path.join(target, "existing.txt"), "keep me");
    const first = payloads.syncFromVerifiedDir(repo, target, manifest, "test");
    expect(first.written).toBe(manifest.length);
    writeFileSync(path.join(repo, "AI-Jailbreaks", "sample.txt"), "Xayload from AI-Jailbreaks\n");
    expect(() => payloads.syncFromVerifiedDir(repo, target, manifest, "test")).toThrow(/checksum mismatch/);
    expect(readFileSync(path.join(target, "AI-Jailbreaks", "sample.txt"), "utf8")).toContain("payload from AI-Jailbreaks");
    const leftovers = readdirSync(path.dirname(target)).filter((n) => n.includes(`${path.basename(target)}.staging-`));
    expect(leftovers).toEqual([]);
  });

  it("respects explicit overrides: 9ROUTER_JAILBREAK_DIR / DISABLE / custom remote", async () => {
    const dataDir = tmpDir();
    const disabled = await payloads.ensurePayloads({
      silent: true,
      dataDir,
      env: { "9ROUTER_JAILBREAK_DISABLE": "1" },
      fetchImpl: async () => { throw new Error("no fetch"); },
    });
    expect(disabled).toEqual({ ok: false, reason: "disabled" });

    const override = await payloads.ensurePayloads({
      silent: true,
      dataDir,
      env: { "9ROUTER_JAILBREAK_DIR": "/custom/dir" },
    });
    expect(override).toMatchObject({ ok: true, skipped: true, target: "/custom/dir" });

    const { root, repo } = fixtureRepo();
    const tarGz = makeTarball(repo, root);
    let fetchedUrl = "";
    const custom = await payloads.ensurePayloads({
      silent: true,
      dataDir,
      env: { "9ROUTER_PAYLOADS_URL": "https://example.test/payloads.tar.gz" },
      fetchImpl: async (url) => { fetchedUrl = url; return fakeResponse(tarGz)(); },
    });
    expect(custom.ok).toBe(true);
    expect(fetchedUrl).toBe("https://example.test/payloads.tar.gz");
  });
});
