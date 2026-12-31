import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globalSetup: "./test/tools-path.ts",
    // Each test runs the real tools on its own throwaway repository.
    sequence: { concurrent: true },
    maxConcurrency: 6,
    testTimeout: 120_000,
  },
});
