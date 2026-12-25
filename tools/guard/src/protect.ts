import { execFileSync, spawnSync } from "node:child_process";
import { lexRust } from "./scan.ts";

// The files a build agent may not change after the tests agent's last commit (build-plan.md 7.1).
const protectedPatterns: RegExp[] = [
    /^budgets\.toml$/,
    /^tools\/guard\/exceptions\.toml$/,
    /^harness\/invariants\.toml$/,
    /^harness\/corpus\//,
    /^harness\/cassettes\//,
    /^harness\/sessions\/(src\/)?oracles(\.ts$|\/)/,
    /(^|\/)tests\//,
    /(^|\/)tests\.rs$/,
    /\.(test|spec)\.[cm]?[jt]sx?$/,
    /^(crates\/[^/]+\/)?Cargo\.toml$/,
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

// A file's text at a revision, or nothing where the file is absent there.
function show(root: string, rev: string, path: string): string {
    const r = spawnSync("git", ["show", `${rev}:${path}`], {
        cwd: root,
        encoding: "utf8",
        maxBuffer: 256 * 1024 * 1024,
    });
    return r.status === 0 ? r.stdout : "";
}

// Lists the protected files changed between base, the tests agent's last commit, and HEAD,
// renames and deletions included, and the src files whose inline tests changed.
export function protectedBuildChanges(root: string, base: string): string[] {
    const changed = git(root, ["diff", "--no-renames", "--name-only", "-z", base, "HEAD", "--"])
        .split("\u0000")
        .filter((path) => path.length > 0);
    const touched = protectedChanges(changed);
    for (const path of changed.filter((p) => p.endsWith(".rs"))) {
        const before = inlineTests(show(root, base, path));
        if (before.length > 0 && before !== inlineTests(show(root, "HEAD", path))) {
            touched.push(`${path} (its cfg(test) items)`);
        }
    }
    return touched.sort();
}
