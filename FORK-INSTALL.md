# Installing this fork — package: `9router-plinian`

This fork is an independent patch of `decolua/9router`. It ships as the CLI
package **`9router-plinian`** (binary `9router-plinian`), so it can coexist with
the official `9router` install. Releases are distributed exclusively as GitHub
Release tarballs — nothing is published to a package registry.

## Quick start (recommended for users)

Requires **Node.js 20.18.1+**.

**Windows (PowerShell):**

```powershell
irm https://raw.githubusercontent.com/Azhar457/9router/master/install.ps1 | iex
9router-plinian
```

The installer checks for Node.js, installs Node LTS with `winget` when needed,
downloads the latest release tarball, and installs it globally. See the root
[`README.md`](./README.md#-install) for manual Windows steps, cmd.exe usage, and
troubleshooting.

**Linux / macOS:**

```bash
curl -fsSL https://github.com/Azhar457/9router/releases/latest/download/9router-plinian-latest.tgz \
  -o /tmp/9router-plinian.tgz
npm install -g /tmp/9router-plinian.tgz
9router-plinian
```

`npm install -g <tarball>` is only the local installer step: it resolves the
package's small runtime dependencies from your configured registry. The
`9router-plinian` build itself comes from GitHub Releases.

## Quick start (contributors)

To rebuild and install your changes into the running tray app in **one step**,
use the Makefile. It builds, packs, and installs into the exact global prefix
the tray actually loads from (a plain `npm i -g` can land in a different
prefix and silently leave the tray on the old build):

```bash
make 9router-plinian     # build + pack + install; then relaunch the tray
```

`make` (no args) prints help.

**Identity & versioning.** The fork's identity is the package/binary name
(`9router-plinian`) plus branding. Keep the `version` field in both
`package.json` and `cli/package.json` exactly equal. Versions are bumped only
when cutting a release (patch fixes are batched; minor releases wait for a
feature set) — see [`VERSIONING.md`](./VERSIONING.md) for the full policy. The
updater compares versions against the latest GitHub Release, and release
tags/tarballs are expected to be unique per version.

## Route A — prebuilt release tarball (users)

Download `9router-plinian-<version>.tgz` (or `9router-plinian-latest.tgz`) from
this fork's **Releases** page, then:

```bash
npm install -g ./9router-plinian-<version>.tgz
```

Works without cloning the repo. The installed binary is `9router-plinian`.

## Route B — build it yourself from a clone

```bash
git clone https://github.com/Azhar457/9router.git
cd 9router
npm install                 # root deps (dashboard build)
npm install --prefix cli    # cli deps (esbuild for the MITM bundle)
make 9router-plinian        # → build + pack + install to the tray's prefix
```

Manual equivalent (only if you skip the Makefile):

```bash
npm run cli:pack            # → ./9router-plinian-<version>.tgz  (~14 MB)
npm install -g ./9router-plinian-<version>.tgz
```

> ⚠️ **Prefix gotcha:** the tray launches the package from the nvm-node global
> prefix, but a plain `npm install -g` may install to `~/.local` instead. If the
> tray doesn't change after install, install to the tray's prefix explicitly:
> `npm install -g --prefix "$(readlink -f ~/.local/bin/9router | sed -E 's#/lib/node_modules/9router-plinian(/cli\.js)?##')" ./9router-plinian-<version>.tgz`
> — or just use `make 9router-plinian`, which does this automatically.

## Route C — nightly/dev straight from your working tree

```bash
node cli/scripts/build-cli.js          # rebuild cli/app from source
cd cli && npm pack --pack-destination .. && cd ..
npm install -g ./9router-plinian-<version>.tgz
```

## Caveats

- **Coexistence**: binary is `9router-plinian`; official `9router` keeps
  working alongside it. Ports still collide if both servers run at once —
  start one of them with `-p <other-port>`.
- **Shared data dir**: both builds persist state under `~/.9router/`
  (SQLite DB, runtime node_modules, logs). Switching between official and
  fork builds is fine, but expect schema migrations to be shared.
- **postinstall scripts**: some npm setups block lifecycle scripts. The package
  needs its postinstall (runtime bootstrap). Allow it once:
  `npm config set allow-scripts=9router-plinian --location=user`. Even if
  skipped, the CLI self-heals missing runtime dependencies on first start.
- **Verify which build you run**: a plinian-developer deployment stamps
  `<install>/app/.plinian-deploy.json`; the hub sidebar also shows the
  Developer item only in this fork.

## Windows notes

Works on Windows 10/11 with Node ≥ 20.18.1 — no compiler/build tools needed
(native SQLite is deliberately NOT bundled; the runtime bootstrap installs a
pure-JS fallback into `%APPDATA%\9router`). The easiest path is the PowerShell
installer in the root README. Known friction points:

1. **Blocked postinstall** (newer npm): if you see an `install-scripts` warning
   during install, allow it once:
   ```powershell
   npm config set allow-scripts=9router-plinian --location=user
   ```
   Even if skipped, the CLI self-heals missing runtime deps on first start.
2. **Firewall prompt**: binding `0.0.0.0` triggers a Windows Firewall dialog.
   Run local-only to skip it entirely:
   ```powershell
   9router-plinian --host 127.0.0.1
   ```
3. **Tray**: uses PowerShell NotifyIcon on Windows (no external binaries);
   Hide-to-Tray writes diagnostics to `%APPDATA%\9router\logs\tray-bg.log`.
4. **Long paths**: only relevant on old Win10 without long-path support —
   keep your global prefix short if installs fail with ENAMETOOLONG.

## Syncing upstream updates (keep Plinian features)

The fork tracks `decolua/9router` as `upstream`. Because Plinian features live
in separate files (`open-sse/rtk/plinian.js`, `plinianPrompts.js`, `godmode.js`,
`headroom.js`, the `/dashboard/developer/*` pages, `plinianScoring.js`, …) that
upstream never touches, pulling upstream in is conflict-free except for the
version field (already handled — see Identity & versioning above).

To absorb a new upstream release:

```bash
git fetch upstream
git rebase upstream/master      # Plinian commits re-apply on top of new upstream
npm install && npm install --prefix cli
npm run build                   # make sure the dashboard still builds green
git push origin master --force-with-lease   # history was rebased
```

The only file that may still conflict is `src/shared/constants/config.js` if an
upstream PR adds new config keys there — resolve by taking both sides. Everything
else (provider registry, translator engine, CLI launcher skeleton) merges cleanly
because the fork does not modify those files.

## Releasing a new build (maintainer)

Follow [`VERSIONING.md`](./VERSIONING.md) to decide MAJOR/MINOR/PATCH and the
batching rules (patch fixes are grouped; docs/tests/refactors do not trigger a
release alone). Release steps:

```bash
# 1. choose the bump from VERSIONING.md and bump BOTH package.json + cli/package.json
# 2. verify tests and clean docs, then commit + push
# 3. build, verify the tarball, tag, and publish the GitHub Release
npm test
npm run release -- --publish --title "v<version> — <summary>" --notes-file /path/to/notes.md
```

`scripts/release.mjs` checks the version pair, clean tree, pushed HEAD, and
missing remote tag; builds the CLI tarball; verifies it contains no bundled
payloads; uploads the versioned + latest tarballs; and confirms the GitHub tag
points at the built commit. Users then install via Route A.
