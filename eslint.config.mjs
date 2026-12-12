import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import tseslint from "typescript-eslint";

const sourceFiles = ["**/*.{ts,tsx}"];
const webFiles = ["apps/web/**/*.{ts,tsx}"];

export default defineConfig([
  globalIgnores([
    "**/.next/**",
    "**/dist/**",
    "**/node_modules/**",
    "**/src/generated/**",
    "**/coverage/**",
    "next-env.d.ts",
  ]),
  ...tseslint.configs.recommended.map((config) => ({ ...config, files: sourceFiles })),
  ...nextVitals.map((config) => ({ ...config, files: webFiles })),
  ...nextTs.map((config) => ({ ...config, files: webFiles })),
  {
    files: sourceFiles,
    rules: {
      "@typescript-eslint/consistent-type-imports": ["error", { prefer: "type-imports" }],
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
      // This is an App Router-only project; the Pages directory heuristic is noise.
      "@next/next/no-html-link-for-pages": "off",
    },
  },
]);
