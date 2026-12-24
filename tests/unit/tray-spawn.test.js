import { afterEach, describe, expect, it } from "vitest";
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const require = createRequire(import.meta.url);
const childProcess = require("node:child_process");
const { ensureTrayAlias, patchSystraySpawn, DISPLAY_NAME } = require(
  "../../cli/src/cli/tray/traySpawn.js"
);
const describeUnix = process.platform === "win32" ? describe.skip : describe;

const tempDirs = [];

function makeTempDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "9r-tray-alias-"));
  tempDirs.push(dir);
  return dir;
}

function writeTrayBin(dir, name = "tray_linux_release") {
  const binPath = path.join(dir, name);
  fs.writeFileSync(binPath, "#!/bin/sh\nexit 0\n");
  fs.chmodSync(binPath, 0o755);
  return binPath;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describeUnix("ensureTrayAlias", () => {
  it("creates a same-directory symlink named after the app", () => {
    const dir = makeTempDir();
    const binPath = writeTrayBin(dir);

    const alias = ensureTrayAlias(binPath);

    expect(DISPLAY_NAME).toBe("9router-plinian");
    expect(alias).toBe(path.join(dir, DISPLAY_NAME));
    expect(fs.lstatSync(alias).isSymbolicLink()).toBe(true);
    expect(fs.readlinkSync(alias)).toBe("tray_linux_release");
    expect(ensureTrayAlias(binPath)).toBe(alias);
  });

  it("repairs a stale or wrong alias", () => {
    const dir = makeTempDir();
    const binPath = writeTrayBin(dir);
    const alias = path.join(dir, DISPLAY_NAME);
    fs.symlinkSync("something-else", alias);

    expect(ensureTrayAlias(binPath)).toBe(alias);
    expect(fs.readlinkSync(alias)).toBe("tray_linux_release");
  });

  it("returns null when the tray binary or symlinks are unavailable", () => {
    expect(ensureTrayAlias(null)).toBeNull();
    expect(ensureTrayAlias(path.join(makeTempDir(), "missing"))).toBeNull();
  });
});

describeUnix("patchSystraySpawn", () => {
  it("redirects systray binary spawns through the alias and restores itself", () => {
    const dir = makeTempDir();
    const binPath = writeTrayBin(dir);
    const realSpawn = childProcess.spawn;
    const calls = [];
    const stub = (file, args, options) => {
      calls.push({ file, args, options });
      return { pid: 12345 };
    };
    childProcess.spawn = stub;

    try {
      const restore = patchSystraySpawn();
      const proc = childProcess.spawn(binPath, [], { stdio: "pipe" });

      expect(proc).toEqual({ pid: 12345 });
      expect(calls).toHaveLength(1);
      expect(calls[0].file).toBe(path.join(dir, DISPLAY_NAME));
      expect(fs.readlinkSync(calls[0].file)).toBe("tray_linux_release");
      // Restored immediately after the tray spawn.
      expect(childProcess.spawn).toBe(stub);
      restore();
    } finally {
      childProcess.spawn = realSpawn;
    }
  });

  it("leaves unrelated spawns and the darwin tray name alone", () => {
    const dir = makeTempDir();
    const darwinBin = writeTrayBin(dir, "tray_darwin_release");
    const realSpawn = childProcess.spawn;
    const calls = [];
    childProcess.spawn = (file) => {
      calls.push(file);
      return { pid: 1 };
    };

    try {
      patchSystraySpawn();
      childProcess.spawn("/usr/bin/env", [], {});
      childProcess.spawn(darwinBin, [], {});
      expect(calls[0]).toBe("/usr/bin/env");
      expect(path.basename(calls[1])).toBe(DISPLAY_NAME);
      expect(fs.readlinkSync(calls[1])).toBe("tray_darwin_release");
    } finally {
      childProcess.spawn = realSpawn;
    }
  });

  it("returns a one-shot restore for failure paths", () => {
    const realSpawn = childProcess.spawn;
    const stub = () => ({ pid: 1 });
    childProcess.spawn = stub;

    try {
      const restore = patchSystraySpawn();
      expect(childProcess.spawn).not.toBe(stub);
      restore();
      expect(childProcess.spawn).toBe(stub);
      restore();
      expect(childProcess.spawn).toBe(stub);
    } finally {
      childProcess.spawn = realSpawn;
    }
  });
});
