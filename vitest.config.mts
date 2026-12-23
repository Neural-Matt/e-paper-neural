import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "src"),
      // Next.js replaces this marker package at build time; tests run on the server already.
      "server-only": path.resolve(import.meta.dirname, "tests/server-only.ts"),
    },
  },
  test: { include: ["tests/**/*.test.ts"], testTimeout: 20000, hookTimeout: 40000, globalSetup: "tests/global-setup.ts", maxWorkers: "50%" },
});
