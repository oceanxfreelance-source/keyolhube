import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)), "server-only": fileURLToPath(new URL("./tests/server-only-stub.ts", import.meta.url)) } },
  test: {
    include: ["tests/unit/**/*.test.ts", "tests/integration/**/*.test.ts"],
    globalSetup: ["tests/integration/global-setup.ts"],
    fileParallelism: false,
    env: { DATABASE_URL: "postgres://procure_app:procure_app_dev@localhost:5432/procure_test", BETTER_AUTH_SECRET: "test-secret-test-secret-test-secret-12345", BETTER_AUTH_URL: "http://localhost:3000" },
    testTimeout: 30000,
    hookTimeout: 60000,
  },
});
