// systray2 hardcodes its bundled Go binaries as tray_linux_release /
// tray_darwin_release and spawns them with that filename, so process managers
// show the upstream dependency name instead of our app. Launch it through a
// same-directory symlink named `9router-plinian` (Linux TASK_COMM_LEN allows
// exactly 15 chars + NUL) so the process shows up under our name.
const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const DISPLAY_NAME = "9router-plinian";
const SYSTEM_TRAY_BIN_RE = /^tray_(?:linux|darwin)_release$/;

function ensureTrayAlias(binPath) {
  if (!binPath || process.platform === "win32") return null;
  try {
    if (!fs.existsSync(binPath)) return null;
    const aliasPath = path.join(path.dirname(binPath), DISPLAY_NAME);
    try {
      if (
        fs.lstatSync(aliasPath).isSymbolicLink() &&
        fs.readlinkSync(aliasPath) === path.basename(binPath)
      ) {
        return aliasPath;
      }
    } catch {}
    try { fs.rmSync(aliasPath, { force: true }); } catch {}
    fs.symlinkSync(path.basename(binPath), aliasPath);
    return aliasPath;
  } catch {
    return null;
  }
}

// Temporarily patch child_process.spawn so systray2 launches the alias. The
// patch self-restores immediately after the tray child is spawned; callers
// also get an idempotent restore function for failure paths before spawn.
function patchSystraySpawn() {
  if (process.platform === "win32") return () => {};
  const originalSpawn = childProcess.spawn;
  let restored = false;

  const restore = () => {
    if (restored) return;
    restored = true;
    if (childProcess.spawn === wrapped) childProcess.spawn = originalSpawn;
  };

  const wrapped = function spawnSystrayProcess(file, args, options) {
    const isSystrayBin = typeof file === "string" && SYSTEM_TRAY_BIN_RE.test(path.basename(file));
    const target = isSystrayBin ? (ensureTrayAlias(file) || file) : file;
    const proc = originalSpawn.call(this, target, args, options);
    if (isSystrayBin) restore();
    return proc;
  };

  childProcess.spawn = wrapped;
  return restore;
}

module.exports = { ensureTrayAlias, patchSystraySpawn, DISPLAY_NAME };
