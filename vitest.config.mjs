import { fileURLToPath } from "node:url";
import testsConfig from "./tests/vitest.config.js";

// Reuse the canonical tests/ config and run from tests/ so `npm test` and
// `npx vitest` behave identically to `cd tests && npx vitest` (excludes live,
// dead/cloud tests, and resolves relative imports consistently).
export default {
  ...testsConfig,
  root: fileURLToPath(new URL("./tests", import.meta.url)),
};
