import { defineConfig } from "vitest/config";
import { playwright } from "@vitest/browser-playwright";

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
    ],
  },
});
