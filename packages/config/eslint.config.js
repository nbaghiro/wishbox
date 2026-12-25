import { fileURLToPath } from "node:url";
import js from "@eslint/js";
import globals from "globals";
import tseslint from "typescript-eslint";

const root = fileURLToPath(new URL("../..", import.meta.url));

const owned = [
    { names: ["drizzle-orm", "drizzle-kit", "pg"], owner: "packages/db" },
    { names: ["@anthropic-ai/sdk"], owner: "packages/agents" },
    { names: ["typescript"], owner: "packages/mechanics" },
    { names: ["openai", "@google/genai"], owner: "packages/images" },
];

const forbidden = [
    { files: ["packages/overlays/**"], names: ["@wishbox/ui", "@wishbox/brand"] },
    {
        files: ["packages/client/**"],
        names: ["@wishbox/agents", "@wishbox/db", "@wishbox/mechanics", "@wishbox/images"],
    },
    { files: ["apps/live/**"], names: ["@wishbox/db"] },
];

// Each file matches one ownership block, since a later block replaces an earlier rule setting.
const ownershipRule = (except) => [
    "error",
    {
        paths: owned
            .filter(({ owner }) => owner !== except)
            .flatMap(({ names, owner }) =>
                names.map((name) => ({ name, message: `Only ${owner} may import it.` })),
            ),
    },
];

const ownership = [
    {
        files: ["**/*.ts", "**/*.tsx"],
        ignores: owned.map(({ owner }) => `${owner}/**`),
        rules: { "no-restricted-imports": ownershipRule("") },
    },
    ...owned.map(({ owner }) => ({
        files: [`${owner}/**/*.ts`, `${owner}/**/*.tsx`],
        rules: { "no-restricted-imports": ownershipRule(owner) },
    })),
];

const boundaries = forbidden.map(({ files, names }) => ({
    files,
    rules: {
        "@typescript-eslint/no-restricted-imports": [
            "error",
            { paths: names.map((name) => ({ name, message: "This package may not import it." })) },
        ],
    },
}));

export default tseslint.config(
    {
        ignores: [
            "**/node_modules/**",
            "**/dist/**",
            "**/.turbo/**",
            "docs/**",
            "packages/spec/**",
        ],
    },
    {
        linterOptions: {
            noInlineConfig: true,
            reportUnusedDisableDirectives: "error",
        },
    },
    js.configs.recommended,
    {
        files: ["**/*.js"],
        languageOptions: { globals: globals.node },
    },
    {
        files: ["**/*.ts", "**/*.tsx"],
        extends: [tseslint.configs.strictTypeChecked],
        languageOptions: {
            parserOptions: {
                project: ["./packages/config/tsconfig.json"],
                tsconfigRootDir: root,
            },
        },
        rules: {
            "@typescript-eslint/no-explicit-any": "error",
            "@typescript-eslint/consistent-type-imports": "error",
            "no-console": "error",
        },
    },
    {
        // Tests narrow parsed TOML, JSON and YAML by assertion and build matchers from
        // placeholder characters.
        files: ["**/tests/**/*.ts"],
        rules: {
            "@typescript-eslint/no-unnecessary-type-assertion": "off",
            "no-control-regex": "off",
        },
    },
    {
        files: ["packages/client/**"],
        rules: {
            "no-restricted-globals": ["error", "document", "window", "navigator", "localStorage"],
        },
    },
    ...ownership,
    ...boundaries,
);
