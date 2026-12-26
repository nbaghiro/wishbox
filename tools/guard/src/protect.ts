import { execFileSync, spawnSync } from "node:child_process";
import { posix } from "node:path";
import { parse } from "smol-toml";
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

// The attributes written just before an index, which apply to the same item.
const attributesBefore = /(#\s*\[(?:[^[\]]|\[[^[\]]*\])*\]\s*)+$/;

// The text of every inline test item, with the attributes above it, and every doctest, so inline
// Rust tests in src/ files are protected like the files in tests/ folders.
export function inlineTests(text: string): string {
    const code = lexRust(text);
    const found: string[] = [];
    let covered = 0;
    for (const m of code.matchAll(testStart)) {
        if (m.index >= covered) {
            const above = attributesBefore.exec(code.slice(covered, m.index))?.[0].length ?? 0;
            const start = m.index - above;
            covered = itemEnd(code, m.index);
            found.push(text.slice(start, covered));
        }
    }
    return [...found, ...doctests(text)].join("\n");
}

// The files that can declare a module file, and the module's name: crates/a/src/geo/walk.rs and
// crates/a/src/geo/walk/mod.rs are declared by `mod walk` in geo.rs, geo/mod.rs, or a crate root.
function declarers(path: string): { name: string; files: string[] } | null {
    const parts = path.split("/");
    const file = parts.at(-1) ?? "";
    const named =
        file === "mod.rs" ? parts.slice(0, -1) : [...parts.slice(0, -1), file.replace(/\.rs$/, "")];
    const name = named.at(-1) ?? "";
    if (["lib", "main"].includes(name) || !/^\w+$/.test(name)) {
        return null;
    }
    const dir = named.slice(0, -1).join("/");
    const files = ["mod.rs", "lib.rs", "main.rs"].map((root) => `${dir}/${root}`);
    return { name, files: [...files, `${dir}.rs`] };
}

// Each `mod <name>` declaration with the attributes above it.
function declarations(text: string, name: string): string {
    const code = lexRust(text);
    const pattern = new RegExp(
        String.raw`((?:#\s*\[(?:[^[\]]|\[[^[\]]*\])*\]\s*)*)(pub(\([^)]*\))?\s+)?mod\s+${name}\s*[;{]`,
        "g",
    );
    return [...code.matchAll(pattern)]
        .map((m) => text.slice(m.index, m.index + m[0].length))
        .join("\n");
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

const apiConfig = /^packages\/[^/]+\/api-extractor\.json$/;

// For each file at base with inline tests, the module files up to the crate root that declare it,
// with their declarations, so a build commit can't compile the tests out from above.
function compiledParents(
    root: string,
    base: string,
    tracked: string[],
): { file: string; child: string; name: string; before: string }[] {
    const found: { file: string; child: string; name: string; before: string }[] = [];
    const seen = new Set<string>();
    const pending = tracked.filter(
        (p) => p.endsWith(".rs") && inlineTests(show(root, base, p)).length > 0,
    );
    while (pending.length > 0) {
        const child = pending.pop() ?? "";
        const parent = declarers(child);
        if (parent === null || seen.has(child)) {
            continue;
        }
        seen.add(child);
        for (const file of parent.files.filter((f) => tracked.includes(f))) {
            const before = declarations(show(root, base, file), parent.name);
            if (before.length > 0) {
                found.push({ file, child, name: parent.name, before });
                pending.push(file);
            }
        }
    }
    return found;
}

// The paths the suites in harness/suites.toml need before they run.
function suiteNeeds(text: string): string[] {
    try {
        const suites: unknown = parse(text)["suite"];
        return (Array.isArray(suites) ? suites : []).flatMap((suite: unknown) => {
            const needs: unknown =
                typeof suite === "object" && suite !== null && "needs" in suite ? suite.needs : [];
            return Array.isArray(needs) ? needs.filter((n) => typeof n === "string") : [];
        });
    } catch {
        return [];
    }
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
// renames and deletions included, the src files whose inline tests or doctests changed, the files
// the test modules at base load and the mod lines that compile them, an API report config changed
// or deleted, and a path a suite needs that was there at base and is gone.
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
    const tracked = git(root, ["ls-tree", "-r", "-z", "--name-only", base, "--"])
        .split("\u0000")
        .filter((p) => p.length > 0);
    for (const path of tracked.filter((p) => p.endsWith(".rs"))) {
        for (const file of testModuleFiles(path, show(root, base, path))) {
            loaded.add(file);
        }
    }
    for (const path of changed.filter((p) => loaded.has(p))) {
        touched.add(`${path} (a test module)`);
    }
    for (const path of compiledParents(root, base, tracked)) {
        if (
            changed.includes(path.file) &&
            path.before !== declarations(show(root, "HEAD", path.file), path.name)
        ) {
            touched.add(`${path.file} (the mod line that compiles ${path.child})`);
        }
    }
    for (const path of changed.filter((p) => apiConfig.test(p) && tracked.includes(p))) {
        touched.add(`${path} (the API report's config)`);
    }
    const head = git(root, ["ls-tree", "-r", "-z", "--name-only", "HEAD", "--"]).split("\u0000");
    const present = (files: string[], path: string): boolean =>
        files.some((file) => file === path || file.startsWith(`${path}/`));
    for (const path of suiteNeeds(show(root, base, "harness/suites.toml"))) {
        if (present(tracked, path) && !present(head, path)) {
            touched.add(`${path} (a suite needs it, so removing it skips the suite)`);
        }
    }
    return [...touched].sort();
}
