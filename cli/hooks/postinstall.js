#!/usr/bin/env node

// Postinstall: warm-up SQLite deps into ~/.9router/runtime so the first
// `9router` start doesn't need network. Failure here is non-fatal —
// cli.js will retry at runtime if anything is missing.
// `npx 9router …` (npm_command=exec) is typically a one-shot `connect` — skip
// the runtime warm-up; cli.js self-heals it if the server is started later.
if (process.env.npm_command === "exec") process.exit(0);

const { ensureSqliteRuntime } = require("./sqliteRuntime");
const { ensureTrayRuntime } = require("./trayRuntime");
const { ensurePayloads } = require("./etlPayloads");

(async () => {
  // Payloads live in the separate Azhar457/9router-payloads repo. Fetch +
  // verify them from GitHub when the package does not ship a bundled archive;
  // fail-open so offline installs still complete (cli.js retries at startup).
  try {
    await ensurePayloads({ silent: false });
  } catch (e) {
    console.warn(`[9router] payload sync skipped: ${e.message}`);
  }

  try {
    ensureSqliteRuntime({ silent: false });
    console.log("[9router] runtime SQLite deps ready");
  } catch (e) {
    console.warn(`[9router] runtime warm-up skipped: ${e.message}`);
  }

  try {
    ensureTrayRuntime({ silent: false });
  } catch (e) {
    console.warn(`[9router] tray runtime skipped: ${e.message}`);
  }

  process.exit(0);
})();
