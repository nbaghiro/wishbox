import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";

// The TypeScript mutation run, cut into chunks that CI runs as parallel jobs (decided 2026-12-28).
// Each package's chunks together mutate every file its shared config would, and every line once:
// the last chunk of a package takes the files no other chunk names, and a split file is cut only
// between top-level statements, so no mutant falls across two chunks.
//
// `runner` picks the shared config: "vitest" runs only the tests that cover a mutant, "command"
// reruns the package's whole test command and is for code the tests reach through a child process.
// `weight` is a rough cost used to balance the shards; it never decides what is mutated.

type Runner = "vitest" | "command";

interface ChunkPlan {
    id: string;
    runner: Runner;
    weight: number;
    file?: string;
    parts?: number;
    files?: string[];
    rest?: boolean;
}

interface Package {
    dir: string;
    env?: Record<string, string>;
    build?: string[];
    chunks: ChunkPlan[];
}

export interface Chunk {
    id: string;
    pkg: Package;
    runner: Runner;
    mutate: string[];
    weight: number;
}

const packages: Package[] = [
    {
        dir: "tools/guard",
        env: { WISHBOX_MUTATION: "1" },
        chunks: [
            { id: "guard-scan", runner: "vitest", file: "src/scan.ts", parts: 4, weight: 4 },
            {
                id: "guard-lib",
                runner: "vitest",
                files: ["src/registry.ts", "src/protect.ts", "src/coverage.ts"],
                weight: 1,
            },
            // cli.ts, validate.ts and drift.ts run as processes in their tests.
            { id: "guard-cli", runner: "command", rest: true, weight: 4 },
        ],
    },
    {
        dir: "packages/mechanics",
        chunks: [{ id: "mechanics", runner: "vitest", rest: true, weight: 2 }],
    },
    {
        dir: "packages/engine",
        build: ["node", "build.ts"],
        chunks: [{ id: "engine", runner: "command", rest: true, weight: 1 }],
    },
    {
        dir: "packages/db",
        chunks: [{ id: "db", runner: "vitest", rest: true, weight: 1 }],
    },
    {
        dir: "harness/trace-compare",
        chunks: [{ id: "trace-compare", runner: "vitest", rest: true, weight: 1 }],
    },
];

const sources = (root: string, dir: string): string[] =>
    globSync("src/**/*.ts", { cwd: join(root, dir) })
        .map((f) => f.split("\\").join("/"))
        .sort();

// Line ranges of `parts` near-equal pieces of a file, each cut where a top-level declaration
// starts: Prettier leaves it in column 0 after a blank line, below a line that closes or ends the
// statement before, so no mutant spans a cut.
const declaration =
    /^(export |async function |function |const |let |class |interface |type |enum |\/\/ )/;

function ranges(text: string, parts: number): [number, number][] {
    const lines = text.split("\n");
    const last = lines.length;
    const starts: number[] = [];
    for (let n = 2; n < last; n += 1) {
        const above = lines.slice(0, n - 2).findLast((line) => line.trim() !== "") ?? "";
        if (
            lines[n - 2] === "" &&
            declaration.test(lines[n - 1] ?? "") &&
            /^(\}|\]|\)|.*;$)/.test(above)
        ) {
            starts.push(n);
        }
    }
    const cuts = [1];
    for (let n = 1; n < parts; n += 1) {
        const target = Math.round((last * n) / parts);
        const previous = cuts.at(-1) ?? 1;
        const next = starts.find((line) => line >= target && line > previous);
        if (next !== undefined) {
            cuts.push(next);
        }
    }
    return cuts.map((start, n): [number, number] => [start, (cuts[n + 1] ?? last + 1) - 1]);
}

// Every chunk of the run, each with the mutate patterns its Stryker config gets.
export function chunks(root: string): Chunk[] {
    return packages.flatMap((pkg) => {
        const all = sources(root, pkg.dir);
        const named = new Set(
            pkg.chunks.flatMap((c) => (c.file !== undefined ? [c.file] : (c.files ?? []))),
        );
        return pkg.chunks.flatMap((c): Chunk[] => {
            if (c.file !== undefined) {
                const file = c.file;
                const text = readFileSync(join(root, pkg.dir, file), "utf8");
                const pieces = ranges(text, c.parts ?? 1);
                return pieces.map(([from, to], n) => ({
                    id: `${c.id}-${String(n + 1)}`,
                    pkg,
                    runner: c.runner,
                    mutate: [`${file}:${String(from)}-${String(to)}`],
                    weight: c.weight / pieces.length,
                }));
            }
            const mutate = c.rest === true ? all.filter((f) => !named.has(f)) : (c.files ?? []);
            return [{ id: c.id, pkg, runner: c.runner, mutate, weight: c.weight }];
        });
    });
}

// The chunks shard `k` of `n` runs: heaviest first, each to the lightest shard so far.
export function shardChunks(root: string, k: number, n: number): Chunk[] {
    const all = chunks(root);
    const load = Array.from({ length: n }, () => 0);
    const owner = new Map<string, number>();
    for (const c of [...all].sort((a, b) => b.weight - a.weight || a.id.localeCompare(b.id))) {
        const lightest = load.indexOf(Math.min(...load));
        load[lightest] = (load[lightest] ?? 0) + c.weight;
        owner.set(c.id, lightest + 1);
    }
    return all.filter((c) => owner.get(c.id) === k);
}

// WISHBOX_SHARD as "k/n", or null when unset.
export function shardOf(value: string | undefined): { k: number; n: number } | null {
    if (value === undefined || value === "") {
        return null;
    }
    const match = /^(\d+)\/(\d+)$/.exec(value);
    const k = Number(match?.[1]);
    const n = Number(match?.[2]);
    if (match === null || n < 1 || k < 1 || k > n) {
        throw new Error(`WISHBOX_SHARD must be k/n with 1 <= k <= n, not ${value}`);
    }
    return { k, n };
}
