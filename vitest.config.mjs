import { fileURLToPath } from "node:url";

export default {
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      "open-sse": fileURLToPath(new URL("./open-sse", import.meta.url)),
    },
  },
};