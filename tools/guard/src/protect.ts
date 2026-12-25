import { execFileSync, spawnSync } from "node:child_process";
import { lexRust } from "./scan.ts";

// A test agent's commit carries this trailer; every other commit on a unit branch is a build
// commit and may not touch the files below (build-plan.md 7.1).
export const testTrailer = "Wishbox-Agent";

const protectedPatterns: RegExp[] = [
    /^budgets\.toml$/,
    /^tools\/guard\/exceptions\.toml$/,
    /^harness\/invariants\.toml$/,
    /^harness\/corpus\//,
    /^harness\/cassettes\//,
    /(^|\/)tests\//,
    /(^|\/)tests\.rs$/,
    /\.(test|spec)\.[cm]?[jt]sx?$/,
    /^crates\/[^/]+\/src\/lib\.rs$/,
    /^packages\/[^/]+\/src\/index\.ts$/,
    /^crates\/[^/]+\/public-api\.txt$/,
    /^packages\/[^/]+\/etc\/[^/]+\.api\.md$/,
];

export function protectedChanges(changed: Iterable<string>): string[] {
    return [...changed].filter((path) => protectedPatterns.some((p) => p.test(path)));
}

const cfgTest = /#\s*\[\s*cfg\s*\([^\]]*\btest\b[^\]]*\)\s*\]/g;

// The text of every item under a cfg(test) attribute, so inline Rust tests in src/ files are
// protected like the files in tests/ folders.
export function inlineTests(text: string): string {
    const code = lexRust(text);
    const found: string[] = [];
    for (const m of code.matchAll(cfgTest)) {
        const rest = code.slice(m.index).search(/[{;]/);
        let end = rest === -1 ? code.length : m.index + rest;
        if (code[end] === "{") {
            let depth = 0;
            do {
                depth += code[end] === "{" ? 1 : code[end] === "}" ? -1 : 0;
                end += 1;
            } while (depth > 0 && end < code.length);
        } else {
            end += 1;
        }
        found.push(text.slice(m.index, end));
    }
    return found.join("\n");
}

function git(root: string, args: string[]): string {
    return execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
}

// A file's text at a revision, or nothing where the file or the revision's parent is absent.
function show(root: string, rev: string, path: string): string {
    const r = spawnSync("git", ["show", `${rev}:${path}`], {
        cwd: root,
        encoding: "utf8",
        maxBuffer: 256 * 1024 * 1024,
    });
    return r.status === 0 ? r.stdout : "";
}

// Lists the protected files each build commit after base changed, renames and deletions included,
// and the src files whose inline tests a build commit changed.
export function protectedBuildChanges(root: string, base: string): string[] {
    const touched = new Set<string>();
    const commits = git(root, ["rev-list", "--reverse", `${base}..HEAD`]).split("\n");
    for (const commit of commits.filter((c) => c.length > 0)) {
        const format = `--format=%(trailers:key=${testTrailer},valueonly)`;
        const roles = git(root, ["log", "-1", format, commit]).split("\n");
        if (roles.some((role) => role.trim() === "tests")) {
            continue;
        }
        const changed = git(root, [
            "diff-tree",
            "-r",
            "--root",
            "--cc",
            "--no-renames",
            "--no-commit-id",
            "--name-only",
            "-z",
            commit,
        ])
            .split("\u0000")
            .filter((path) => path.length > 0);
        for (const path of protectedChanges(changed)) {
            touched.add(path);
        }
        for (const path of changed.filter((p) => p.endsWith(".rs"))) {
            const before = inlineTests(show(root, `${commit}^`, path));
            if (before.length > 0 && before !== inlineTests(show(root, commit, path))) {
                touched.add(`${path} (its cfg(test) items)`);
            }
        }
    }
    return [...touched].sort();
}
