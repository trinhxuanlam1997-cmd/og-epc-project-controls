import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

/** Performance benchmark (npm run perf): not part of npm test. */
export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: { environment: "node", include: ["perf/**/*.perf.ts"], testTimeout: 3_600_000, hookTimeout: 600_000, reporters: ["verbose"] },
});
