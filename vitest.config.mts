import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  // Same "@/..." imports as tsconfig.json
  resolve: { alias: { "@": fileURLToPath(new URL(".", import.meta.url)).replace(/[\\/]$/, "") } },
  test: {
    // Keep Playwright's browser tests out of Vitest
    exclude: ["e2e/**", "node_modules/**", ".next/**"],
  },
});
