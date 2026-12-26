import eslintConfigPrettier from "eslint-config-prettier";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: ["dist/**", ".github/context-mode/**"],
  },
  ...tseslint.configs.recommended,
  {
    files: ["**/*.ts"],
    rules: {
      "no-redeclare": "error",
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_", ignoreRestSiblings: true },
      ],
    },
  },
  {
    files: ["src/**/*.ts"],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      "@typescript-eslint/no-floating-promises": "error",
      "max-lines": ["error", { max: 500, skipBlankLines: true, skipComments: true }],
      complexity: ["error", 15],
    },
  },
  {
    files: ["src/cad/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["**/ui/**", "../ui/**", "../../ui/**", "src/ui/**"],
              message: "src/cad/ must remain pure and DOM-free (never import from src/ui/).",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["src/ui/**/*.ts"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "MemberExpression[object.name='actions'][property.name=/^(rebuild3D|recomputeProposals)$/]",
          message:
            "UI modules must only dispatch state changes; doc rebuilds via projectStore.subscribe and tool state via onToolChange.",
        },
      ],
    },
  },
  {
    files: ["src/ui/locales/*.ts", "src/cad/enclosure/strokeFont.ts"],
    rules: {
      "max-lines": "off",
    },
  },
  {
    files: ["tests/**/*.ts"],
    rules: {
      "@typescript-eslint/no-this-alias": "off",
    },
  },
  eslintConfigPrettier,
);
