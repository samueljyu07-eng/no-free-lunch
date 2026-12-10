import { defineConfig } from "vitest/config";
import { playwright } from "@vitest/browser-playwright";
import { fileURLToPath } from "node:url";

const web = (p: string) => fileURLToPath(new URL(`./apps/web/${p}`, import.meta.url));

const engineTests = ["packages/engine/test/**/*.test.ts"];

export default defineConfig({
  test: {
    projects: [
      {
        test: { name: "engine-node", include: engineTests, environment: "node" },
      },
      {
        // The same engine tests in a real headless Chromium, to prove the
        // browser computes exactly what the server's Node replay computes.
        test: {
          name: "engine-browser",
          include: engineTests,
          browser: {
            enabled: true,
            provider: playwright(),
            headless: true,
            instances: [{ browser: "chromium" }],
          },
        },
      },
      {
        // Server-side web code (payment adapters, economy maths) in Node.
        resolve: {
          alias: { "server-only": web("test/server-only-stub.ts"), "@": web("src") },
        },
        test: { name: "web", include: ["apps/web/test/**/*.test.ts"], environment: "node" },
      },
      {
        // Schema, ledger and RLS tests against a real (embedded) Postgres 17.
        test: {
          name: "db",
          include: ["supabase/tests/**/*.test.ts"],
          environment: "node",
          globalSetup: ["supabase/tests/global-setup.ts"],
          fileParallelism: false,
          testTimeout: 30_000,
          hookTimeout: 120_000,
        },
      },
    ],
  },
});
