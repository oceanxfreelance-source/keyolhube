import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { FlatCompat } from "@eslint/eslintrc";

const compat = new FlatCompat({ baseDirectory: dirname(fileURLToPath(import.meta.url)) });

const config = [
  { ignores: [".next/**", "node_modules/**", "drizzle/**", "test-results/**", "playwright-report/**", "next-env.d.ts"] },
  ...compat.extends("next/core-web-vitals", "next/typescript"),
  {
    rules: {
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
      // Pages and components must not import the raw database; go through src/modules (tenant-scoped).
      "no-restricted-imports": ["error", { patterns: [{ group: ["@/db/pool", "pg"], message: "Use withTenant()/withSystem() from @/db instead." }] }],
    },
  },
  { files: ["src/db/**", "src/lib/auth.ts", "scripts/**", "tests/**"], rules: { "no-restricted-imports": "off" } },
];

export default config;
