# Versioning & Release Policy

9Router-Plinian uses **Semantic Versioning** (`MAJOR.MINOR.PATCH`) with a single
version shared by the root `package.json`, `cli/package.json`, and the GitHub
Release tag (`v<version>`). Versions are bumped **only when cutting a release**,
not on every commit.

Current series: `0.6.909`. The `900+` patch numbers were historical; normal
increments continue from the current number (`0.6.910`, `0.6.911`, …). The next
minor release is `0.7.0`.

## Which number changes

| Change | Bump | Examples |
| --- | --- | --- |
| **MAJOR** (`X.0.0`) | Breaking compatibility, after `1.0.0` only | Removed/renamed public API or env var, incompatible config/DB migration, changed install contract |
| **MINOR** (`0.Y.0` / `X.Y.0`) | New user-facing capability, or a breaking change while still `0.x` | New provider, new endpoint/model/feature, new dashboard tool, installer/CLI capability, an upstream sync that adds features |
| **PATCH** (`0.Y.Z` / `X.Y.Z`) | Backward-compatible fixes and maintenance | Bug fixes, tray/install/update fixes, security patches, dependency pins, packaging/build fixes, docs corrections |

While on `0.x`, breaking changes bump **MINOR** (per SemVer pre-1.0 rules) and
must be called out in the release notes. After `1.0.0`, they bump **MAJOR**.
`1.0.0` itself is cut only when the install/update/API surface is considered
stable.

Commit type is a hint, not an automatic release trigger:

- `feat:` → candidate for next **MINOR**
- `fix:` / `perf:` / `refactor:` that changes behavior → candidate for next **PATCH**
- `docs:` / `chore:` / `test:` / internal `refactor:` / CI-only → **no release by itself**; rides along with the next PATCH
- `!` / `BREAKING CHANGE:` → **MINOR** while on `0.x`, **MAJOR** after `1.0.0`

When a batch mixes features and fixes, the highest applicable bump wins
(e.g. one new feature + several fixes → **MINOR**).

## Release cadence (avoid release spam)

- **Bump at cut time.** Normal commits keep their commit message; change
  `version` in both `package.json` and `cli/package.json` in the release commit
  only. Never create a GitHub Release for a WIP or version-only commit.
- **Patch train: at most about once per week.** Collect user-visible fixes and
  maintainers only need one release. If there are multiple small fixes in the
  same week, wait and ship them together. Docs-, tests-, or refactor-only
  changes do not justify a release on their own.
- **Minor train: only when a planned feature set is complete.** Don't release a
  minor for every feature commit. Normally at least 1–2 weeks between minor
  releases unless an upstream merge or security issue requires otherwise.
- **Upstream syncs are batched.** One sync release for the whole merge; use
  MINOR if it brings new capabilities, PATCH if it only brings fixes.
- **Immediate PATCH hotfix is allowed** when users are blocked or at risk:
  security vulnerability, data loss/corruption risk, install/update broken,
  app/server/tray fails to start, or a critical regression with a known fix.
  It still uses the normal version bump and tarball verification.
- **Pre-releases are optional** for risky work: `v0.7.0-rc.1` (tag published as
  a GitHub pre-release, never `latest`). Promote to the final tag/version once
  verified.

## Release notes

Group changes by `Added` / `Changed` / `Fixed` / `Security` (or `## Changes`
for small patches) and include the install block. Breaking changes while on
`0.x` go at the top with a migration note.

## Release cut checklist (maintainer)

1. Confirm the batch meets the cadence/threshold above and choose the bump from
   the table.
2. Run `npm test`; lint changed files. Working tree must be clean.
3. Bump `version` in **both** `package.json` and `cli/package.json`, commit and
   push the release commit.
4. Publish:
   ```bash
   npm run release -- --publish --title "v<version> — <summary>" --notes-file /path/to/notes.md
   ```
5. Verify the release tag points at the release commit and install the new
   tarball into the tray's actual prefix; restart the tray and check
   `/api/health`.
6. Remove generated build artifacts before finishing (`cli/app`, tarballs,
   `.next-cli-build`, `cli/.build-home`).

`scripts/release.mjs` mechanically checks the matching version pair, clean
pushed tree, unused tag, tarball version/payload exclusions, and that the
GitHub tag targets the built commit.
