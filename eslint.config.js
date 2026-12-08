import tsParser from "@typescript-eslint/parser";
import tsPlugin from "@typescript-eslint/eslint-plugin";

export default [
  {
    // Global ignores. Explicitly excludes the MoAI harness's own internal
    // directories (.claude/, .moai/) — this config is scoped to the
    // SPEC-DB-001 TypeScript packages only (packages/*, tests/) and MUST
    // NOT lint unrelated harness-internal JS files outside this SPEC's scope.
    ignores: [
      "**/dist/**",
      "**/node_modules/**",
      "**/coverage/**",
      ".claude/**",
      ".moai/**",
      ".git/**",
      ".github/**"
    ]
  },
  {
    files: ["packages/*/src/**/*.ts", "packages/*/tests/**/*.ts", "tests/**/*.ts"],
    languageOptions: {
      parser: tsParser,
      parserOptions: {
        ecmaVersion: 2022,
        sourceType: "module"
      }
    },
    plugins: {
      "@typescript-eslint": tsPlugin
    },
    rules: {
      "no-unused-vars": "off",
      "@typescript-eslint/no-unused-vars": ["warn", { argsIgnorePattern: "^_" }],
      "@typescript-eslint/no-explicit-any": "warn",
      "no-undef": "off"
    }
  }
];
