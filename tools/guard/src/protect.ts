import { execFileSync, spawnSync } from "node:child_process";
import { posix } from "node:path";
import { lexRust } from "./scan.ts";

// The files a build agent may not change after the tests agent's last commit (build-plan.md 7.1).
// Snapshots are test expectations, the planted-bug crate and its script are the A8 and ABI-15
// test assets, and the Solid component packages have a .tsx entry file.
const protectedPatterns: RegExp[] = [
    /^budgets\.toml$/,
    /^tools\/guard\/exceptions\.toml$/,
    /^tools\/guard\/plants\/(?!Cargo\.toml$)/,
    /^harness\/invariants\.toml$/,
    /^harness\/suites\.toml$/,
    /^harness\/corpus\//,
    /^harness\/cassettes\//,
    /^harness\/sessions\/(src\/)?oracles(\.ts$|\/)/,
    /(^|\/)tests\//,
    /(^|\/)tests\.rs$/,
    /\.(test|spec)\.[cm]?[jt]sx?$/,
    /(^|\/)__snapshots__\//,
    /(^|\/)snapshots\/[^/]+\.snap$/,
    /^crates\/[^/]+\/src\/lib\.rs$/,
    /^packages\/[^/]+\/src\/index\.ts$/,
    /^packages\/(ui|overlays|brand)\/src\/index\.tsx$/,
    /^crates\/[^/]+\/public-api\.txt$/,
    /^packages\/[^/]+\/etc\/[^/]+\.api\.md$/,
];

export function protectedChanges(changed: Iterable<string>): string[] {
    return [...changed].filter((path) => protectedPatterns.some((p) => p.test(path)));
}

// An inline test starts at a cfg(test) attribute, a bare #[test] attribute or a tests module,
// whether or not cfg(test) sits on it.
const testStart =
    /#\s*\[\s*cfg\s*\([^\]]*\btest\b[^\]]*\)\s*\]|#\s*\[\s*test\s*\]|\bmod\s+tests?\b/g;

function itemEnd(code: string, start: number): number {
    const rest = code.slice(start).search(/[{;]/);
    let end = rest === -1 ? code.length : start + rest;
    if (code[end] !== "{") {
        return end + 1;
    }
    let depth = 0;
    do {
        depth += code[end] === "{" ? 1 : code[end] === "}" ? -1 : 0;
        end += 1;
    } while (depth > 0 && end < code.length);
    return end;
}

// Each run of doc comment lines and each doc block comment that holds a code fence, which rustdoc
// runs as a doctest.
function doctests(text: string): string[] {
    const found: string[] = [];
    const fenced = (block: string): boolean => block.includes("```") || block.includes("~~~");
    let run: string[] = [];
    for (const line of [...text.split("\n"), ""]) {
        if (/^\s*\/\/[/!]/.test(line)) {
            run.push(line);
        } else {
            if (fenced(run.join("\n"))) {
                found.push(run.join("\n"));
            }
            run = [];
        }
    }
    for (const m of text.matchAll(/\/\*[*!][\s\S]*?\*\//g)) {
        if (fenced(m[0])) {
            found.push(m[0]);
        }
    }
    return found;
}

// The text of every inline test item and doctest, so inline Rust tests in src/ files are protected
// like the files in tests/ folders.
export function inlineTests(text: string): string {
    const code = lexRust(text);
    const found: string[] = [];
    let covered = 0;
    for (const m of code.matchAll(testStart)) {
        if (m.index >= covered) {
            covered = itemEnd(code, m.index);
            found.push(text.slice(m.index, covered));
        }
    }
    return [...found, ...doctests(text)].join("\n");
}

// The files the out-of-line modules among a file's inline tests load, by #[path] or by name.
function testModuleFiles(path: string, text: string): string[] {
    const dir = posix.dirname(path);
    const base = posix.basename(path);
    const own = ["lib.rs", "main.rs", "mod.rs"].includes(base)
        ? dir
        : posix.join(dir, base.replace(/\.rs$/, ""));
    const tests = inlineTests(text);
    const files: string[] = [];
    for (const m of tests.matchAll(/#\s*\[\s*path\s*=\s*"([^"]+)"\s*\]/g)) {
        files.push(posix.normalize(posix.join(dir, m[1] ?? "")));
    }
    for (const m of tests.matchAll(/\bmod\s+(\w+)\s*;/g)) {
        const name = m[1] ?? "";
        files.push(posix.join(own, `${name}.rs`), posix.join(own, name, "mod.rs"));
    }
    return files;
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
// renames and deletions included, the src files whose inline tests or doctests changed, and the
// files the test modules at base load.
export function protectedBuildChanges(root: string, base: string): string[] {
    const changed = git(root, ["diff", "--no-renames", "--name-only", "-z", base, "HEAD", "--"])
        .split("\u0000")
        .filter((path) => path.length > 0);
    const touched = new Set(protectedChanges(changed));
    for (const path of changed.filter((p) => p.endsWith(".rs"))) {
        const before = inlineTests(show(root, base, path));
        if (before.length > 0 && before !== inlineTests(show(root, "HEAD", path))) {
            touched.add(`${path} (its inline tests)`);
        }
    }
    const loaded = new Set<string>();
    for (const path of git(root, ["ls-tree", "-r", "-z", "--name-only", base, "--"])
        .split("\u0000")
        .filter((p) => p.endsWith(".rs"))) {
        for (const file of testModuleFiles(path, show(root, base, path))) {
            loaded.add(file);
        }
    }
    for (const path of changed.filter((p) => loaded.has(p))) {
        touched.add(`${path} (a test module)`);
    }
    return [...touched].sort();
}
