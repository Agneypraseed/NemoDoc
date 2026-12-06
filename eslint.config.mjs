import tseslint from "typescript-eslint";

export default [
  {
    files: ["src/**/*.{ts,tsx}", "server/**/*.ts"],
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    plugins: { "@typescript-eslint": tseslint.plugin },
    rules: {
      complexity: ["error", { max: 18, variant: "modified" }],
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/switch-exhaustiveness-check": "error",
      "@typescript-eslint/no-unnecessary-type-assertion": "error",
      "no-constant-binary-expression": "error",
      "no-duplicate-case": "error",
    },
  },
  {
    files: [
      "server/model-observer.ts",
      "server/model-transport.ts",
      "server/trace-store.ts",
      "server/workspace/read-tools.ts",
      "src/lib/research-report.ts",
    ],
    rules: {
      "@typescript-eslint/no-unsafe-assignment": "error",
      "@typescript-eslint/no-unsafe-member-access": "error",
    },
  },
];
