import { fileURLToPath } from "node:url";
import js from "@eslint/js";
import { defineConfig } from "eslint/config";
import globals from "globals";
import tseslint from "typescript-eslint";

const root = fileURLToPath(new URL("../..", import.meta.url));

// tsc type-checks the JavaScript as well, so every script gets the typed rules and boundaries.
const scripts = ["ts", "tsx", "mts", "cts", "js", "jsx", "mjs", "cjs"];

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
/** @type {(except: string) => import("eslint").Linter.RuleEntry} */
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
        files: scripts.map((ext) => `**/*.${ext}`),
        ignores: owned.map(({ owner }) => `${owner}/**`),
        rules: { "no-restricted-imports": ownershipRule("") },
    },
    ...owned.map(({ owner }) => ({
        files: scripts.map((ext) => `${owner}/**/*.${ext}`),
        rules: { "no-restricted-imports": ownershipRule(owner) },
    })),
];

/** @type {import("eslint").Linter.Config[]} */
const boundaries = forbidden.map(({ files, names }) => ({
    files: files.flatMap((glob) => scripts.map((ext) => `${glob}/*.${ext}`)),
    rules: {
        "@typescript-eslint/no-restricted-imports": [
            "error",
            { paths: names.map((name) => ({ name, message: "This package may not import it." })) },
        ],
    },
}));

export default defineConfig(
    {
        ignores: [
            ".claude/**",
            ".scratchpad/**",
            "**/node_modules/**",
            "**/dist/**",
            "**/.turbo/**",
            "**/coverage/**",
            "**/reports/mutation/**",
            "**/.stryker-tmp/**",
            "**/stryker-setup-*.js",
            ".docs/**",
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
        files: ["**/*.js", "**/*.mjs", "**/*.cjs"],
        languageOptions: { globals: globals.node },
        rules: { "no-console": "error" },
    },
    {
        files: ["**/*.cjs"],
        languageOptions: { sourceType: "commonjs" },
    },
    {
        files: scripts.map((ext) => `**/*.${ext}`),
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
        files: ["packages/client/**"],
        rules: {
            "no-restricted-globals": ["error", "document", "window", "navigator", "localStorage"],
        },
    },
    ...ownership,
    ...boundaries,
);
