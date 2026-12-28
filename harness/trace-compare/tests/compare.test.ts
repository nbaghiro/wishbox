import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
    compareTraces,
    describeDifference,
    firstDifference,
    fromPageRun,
    groupName,
    matrixReport,
    matrixTargets,
    readHashGroups,
    readTraceOut,
    toPageJobs,
    type GroupsAt,
    type TraceJob,
    type TraceOut,
} from "../src/index.ts";

// The determinism matrix's pure runner logic, without a browser, a device, a native build or an
// engine: which targets a run covers (build-plan.md 6.7, the devices tier decided 2026-12-28),
// reading TraceOut (spec/abi-v1.md 11.6) and hash_groups (9.3), the first difference at the steps
// the matrix compares, the comparison of two traces, the report, and the job format the page, the
// Worker and the apps share.

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../../..");

const COMMIT_X64 = ["native-x86_64", "node", "chromium", "firefox", "webkit", "workerd"];
const COMMIT_ARM = ["native-aarch64", "node", "chromium", "firefox", "webkit", "workerd"];
const WEBVIEWS = ["ios-wkwebview", "android-webview"];

describe("the targets a matrix run covers (build-plan.md 6.7)", () => {
    it("gives the whole tier when the run names no targets", () => {
        expect(matrixTargets("commit", undefined, "x64")).toEqual(COMMIT_X64);
        expect(matrixTargets("commit", undefined, "arm64")).toEqual(COMMIT_ARM);
        expect(matrixTargets("nightly", undefined, "x64")).toEqual(COMMIT_X64);
        expect(matrixTargets("nightly", undefined, "arm64")).toEqual(COMMIT_ARM);
        expect(matrixTargets("devices", undefined, "x64")).toEqual(WEBVIEWS);
        expect(matrixTargets("devices", undefined, "arm64")).toEqual(WEBVIEWS);
    });

    it("gives only the targets the run names, in the tier's order and once each", () => {
        expect(matrixTargets("devices", "ios-wkwebview", "arm64")).toEqual(["ios-wkwebview"]);
        expect(matrixTargets("devices", "android-webview", "x64")).toEqual(["android-webview"]);
        expect(matrixTargets("devices", "android-webview,ios-wkwebview", "arm64")).toEqual(
            WEBVIEWS,
        );
        expect(matrixTargets("devices", " ios-wkwebview ,ios-wkwebview", "x64")).toEqual([
            "ios-wkwebview",
        ]);
        expect(matrixTargets("nightly", COMMIT_X64.join(","), "x64")).toEqual(COMMIT_X64);
        expect(matrixTargets("nightly", "webkit,native-aarch64", "arm64")).toEqual([
            "native-aarch64",
            "webkit",
        ]);
        expect(matrixTargets("commit", " workerd , node ,node", "x64")).toEqual([
            "node",
            "workerd",
        ]);
    });

    it("runs the WebView apps only in the devices tier, and nothing else there", () => {
        for (const tier of ["commit", "nightly"]) {
            expect(() => matrixTargets(tier, "ios-wkwebview", "arm64")).toThrow(/ios-wkwebview/);
            expect(() => matrixTargets(tier, "node,android-webview", "x64")).toThrow(
                /android-webview/,
            );
        }
        for (const other of [...COMMIT_X64, "native-aarch64"]) {
            expect(() => matrixTargets("devices", other, "x64"), other).toThrow(other);
            expect(
                () => matrixTargets("devices", `ios-wkwebview,${other}`, "arm64"),
                other,
            ).toThrow(other);
        }
    });

    it("refuses a target the tier doesn't have, or another architecture's native host", () => {
        expect(() => matrixTargets("nightly", "native-aarch64", "x64")).toThrow(/native-aarch64/);
        expect(() => matrixTargets("nightly", "native-x86_64", "arm64")).toThrow(/native-x86_64/);
        expect(() => matrixTargets("commit", "native-aarch64", "x64")).toThrow(/native-aarch64/);
        expect(() => matrixTargets("nightly", "node,safari", "x64")).toThrow(/safari/);
        expect(() => matrixTargets("devices", "ios-safari", "arm64")).toThrow(/ios-safari/);
    });

    it("refuses a list that names nothing, so a run is never green on no targets", () => {
        for (const tier of ["commit", "nightly", "devices"]) {
            expect(() => matrixTargets(tier, "", "x64"), tier).toThrow();
            expect(() => matrixTargets(tier, " , ", "x64"), tier).toThrow();
        }
    });

    it("refuses a tier other than commit, nightly or devices, and a host with no native target", () => {
        expect(() => matrixTargets("weekly", undefined, "x64")).toThrow(/weekly/);
        expect(() => matrixTargets("release", "ios-wkwebview", "arm64")).toThrow(/release/);
        expect(() => matrixTargets("Devices", undefined, "arm64")).toThrow(/Devices/);
        expect(() => matrixTargets("", undefined, "x64")).toThrow();
        expect(() => matrixTargets("commit", undefined, "ia32")).toThrow(/ia32/);
        expect(() => matrixTargets("nightly", "node", "riscv64")).toThrow(/riscv64/);
    });
});

interface Header {
    readonly status: number;
    readonly stepsRun: number;
    readonly stop: number;
    readonly flags: number;
    readonly faultKind: number;
    readonly faultStep: number;
    readonly faultPhase: number;
    readonly finalHash: Uint8Array;
}

const HEADER: Header = {
    status: 0x0000_0509,
    stepsRun: 3,
    stop: 2,
    flags: 1,
    faultKind: 0x0102,
    faultStep: 0x0a0b_0c0d,
    faultPhase: 4,
    finalHash: Uint8Array.from({ length: 32 }, (_, n) => n + 1),
};

// TraceOut as spec/abi-v1.md 11.6 lays it out, written here byte by byte.
function traceOutBytes(header: Header, hashes: readonly bigint[], reserved = 0): Uint8Array {
    const bytes = new Uint8Array(56 + 8 * hashes.length);
    const view = new DataView(bytes.buffer);
    view.setUint32(0, header.status, true);
    view.setUint32(4, header.stepsRun, true);
    view.setUint8(8, header.stop);
    view.setUint8(9, header.flags);
    view.setUint16(10, header.faultKind, true);
    view.setUint32(12, header.faultStep, true);
    view.setUint8(16, header.faultPhase);
    bytes.fill(reserved, 17, 24);
    bytes.set(header.finalHash, 24);
    hashes.forEach((hash, n) => {
        view.setBigUint64(56 + 8 * n, hash, true);
    });
    return bytes;
}

function traceOut(header: Header, hashes: readonly bigint[]): TraceOut {
    return readTraceOut(traceOutBytes({ ...header, stepsRun: hashes.length }, hashes));
}

interface Group {
    readonly id: number;
    readonly version: number;
    readonly hash: bigint;
}

// What hash_groups writes (spec/abi-v1.md 9.3), written here byte by byte.
function groupBytes(groups: readonly Group[]): Uint8Array {
    const bytes = new Uint8Array(8 + 16 * groups.length);
    const view = new DataView(bytes.buffer);
    view.setUint32(0, groups.length, true);
    view.setUint32(4, 0xdead_beef, true);
    groups.forEach((g, n) => {
        view.setUint16(8 + 16 * n, g.id, true);
        view.setUint16(10 + 16 * n, g.version, true);
        view.setUint32(12 + 16 * n, 0x0bad_f00d, true);
        view.setBigUint64(16 + 16 * n, g.hash, true);
    });
    return bytes;
}

function within(bytes: Uint8Array): Uint8Array {
    const wider = new Uint8Array(bytes.length + 11);
    wider.fill(0xee);
    wider.set(bytes, 5);
    return wider.subarray(5, 5 + bytes.length);
}

describe("reading TraceOut (spec/abi-v1.md 11.6)", () => {
    const hashes = [0xffff_ffff_ffff_ffffn, 1n, 0x0123_4567_89ab_cdefn];

    it("reads every header field at its offset and one hash64 per step, step 0 first", () => {
        const out = readTraceOut(traceOutBytes(HEADER, hashes, 0x5a));
        expect(out.status).toBe(0x0509);
        expect(out.stepsRun).toBe(3);
        expect(out.stop).toBe(2);
        expect(out.flags).toBe(1);
        expect(out.faultKind).toBe(0x0102);
        expect(out.faultStep).toBe(0x0a0b_0c0d);
        expect(out.faultPhase).toBe(4);
        expect([...out.reserved]).toEqual([0x5a, 0x5a, 0x5a, 0x5a, 0x5a, 0x5a, 0x5a]);
        expect([...out.finalHash]).toEqual([...HEADER.finalHash]);
        expect(out.hashes).toEqual(hashes);
    });

    it("reads a TraceOut that sits inside a larger buffer", () => {
        const out = readTraceOut(within(traceOutBytes(HEADER, hashes)));
        expect(out.status).toBe(0x0509);
        expect(out.faultStep).toBe(0x0a0b_0c0d);
        expect([...out.reserved]).toEqual([0, 0, 0, 0, 0, 0, 0]);
        expect([...out.finalHash]).toEqual([...HEADER.finalHash]);
        expect(out.hashes).toEqual(hashes);
    });

    it("reads a trace that ran no steps", () => {
        const out = readTraceOut(traceOutBytes({ ...HEADER, stepsRun: 0 }, []));
        expect(out.stepsRun).toBe(0);
        expect(out.hashes).toEqual([]);
    });

    it("refuses bytes shorter than the header or not 56 + 8 × steps_run long", () => {
        expect(() => readTraceOut(new Uint8Array(0))).toThrow();
        expect(() => readTraceOut(new Uint8Array(55))).toThrow(/56/);
        const bytes = traceOutBytes(HEADER, hashes);
        expect(() => readTraceOut(bytes.subarray(0, bytes.length - 1))).toThrow(/80/);
        const longer = new Uint8Array(bytes.length + 8);
        longer.set(bytes);
        expect(() => readTraceOut(longer)).toThrow(/80/);
        expect(() => readTraceOut(bytes.subarray(0, 56))).toThrow(/80/);
    });
});

describe("reading hash_groups and naming its sections (spec/abi-v1.md 9.2, 9.3)", () => {
    const groups: Group[] = [
        { id: 1, version: 1, hash: 0xffff_ffff_ffff_fff0n },
        { id: 2, version: 3, hash: 2n },
        { id: 19, version: 0xfffe, hash: 0x8000_0000_0000_0001n },
    ];

    it("reads the id, version and hash of each section and skips the reserved words", () => {
        expect(readHashGroups(groupBytes(groups))).toEqual(groups);
        expect(readHashGroups(within(groupBytes(groups)))).toEqual(groups);
        expect(readHashGroups(groupBytes([]))).toEqual([]);
    });

    it("refuses bytes shorter than the count or not 8 + 16 × count long", () => {
        expect(() => readHashGroups(new Uint8Array(7))).toThrow(/8/);
        const bytes = groupBytes(groups);
        expect(() => readHashGroups(bytes.subarray(0, bytes.length - 1))).toThrow(/56/);
        const longer = new Uint8Array(bytes.length + 16);
        longer.set(bytes);
        expect(() => readHashGroups(longer)).toThrow(/56/);
    });

    it("names every section of the state stream by its id", () => {
        const names = [
            "core",
            "instances",
            "transform",
            "motion",
            "commands",
            "contacts",
            "modes",
            "stats",
            "machines",
            "schedules",
            "slots",
            "graphs",
            "controls",
            "becomes",
            "seats",
            "outcome",
            "rng",
            "modules",
            "events",
        ];
        names.forEach((name, n) => {
            expect(groupName(n + 1)).toBe(`${name} (section ${String(n + 1)})`);
        });
        expect(groupName(0)).toBe("unknown (section 0)");
        expect(groupName(20)).toBe("unknown (section 20)");
    });
});

const CORE = [
    { id: 1, version: 1, hash: 10n },
    { id: 2, version: 1, hash: 20n },
    { id: 15, version: 1, hash: 150n },
];

// Hash groups for both sides that differ in `section`, recording each step it's asked for.
function groupsDiffering(section: number | null): { asked: number[]; at: GroupsAt } {
    const asked: number[] = [];
    const other = CORE.map((g) => (g.id === section ? { ...g, hash: g.hash + 1n } : g));
    return {
        asked,
        at: (step) => {
            asked.push(step);
            return Promise.resolve([groupBytes(CORE), groupBytes(other)] as const);
        },
    };
}

function hashRun(length: number): bigint[] {
    return Array.from({ length }, (_, n) => BigInt(n) * 0x9e37_79b9n + 7n);
}

function changed(hashes: readonly bigint[], steps: readonly number[]): bigint[] {
    return hashes.map((hash, n) => (steps.includes(n) ? hash ^ 0xffn : hash));
}

describe("the first difference (build-plan.md 6.7)", () => {
    const a = hashRun(2_000);

    async function first(b: readonly bigint[], x: readonly bigint[] = a): Promise<number | null> {
        const groups = groupsDiffering(1);
        const found = await firstDifference(x, b, groups.at);
        if (found === null) {
            expect(groups.asked).toEqual([]);
            return null;
        }
        expect(groups.asked).toEqual([found.step]);
        return found.step;
    }

    it("finds none in equal traces and asks for no group hashes", async () => {
        expect(await first(a)).toBeNull();
        expect(await first([], [])).toBeNull();
    });

    it("compares every one of the first 600 steps", async () => {
        expect(await first(changed(a, [0]))).toBe(0);
        expect(await first(changed(a, [1]))).toBe(1);
        expect(await first(changed(a, [17, 400]))).toBe(17);
        expect(await first(changed(a, [599]))).toBe(599);
    });

    it("compares every 60th step after the first 600", async () => {
        expect(await first(changed(a, [600]))).toBe(600);
        expect(await first(changed(a, [601]))).toBeNull();
        expect(await first(changed(a, [659]))).toBeNull();
        expect(await first(changed(a, [660]))).toBe(660);
        expect(await first(changed(a, [1_380]))).toBe(1_380);
        const from601 = Array.from({ length: 1_399 }, (_, n) => 601 + n);
        expect(await first(changed(a, from601))).toBe(660);
    });

    it("compares the last step too", async () => {
        expect(await first(changed(a, [1_999]))).toBe(1_999);
        expect(await first(changed(a, [1_998]))).toBeNull();
        const short = hashRun(661);
        expect(await first(changed(short, [660]), short)).toBe(660);
        expect(await first(changed(short, [659]), short)).toBeNull();
        expect(await first([5n], [6n])).toBe(0);
    });

    it("finds where a shorter trace ends", async () => {
        expect(await first(a.slice(0, 10))).toBe(10);
        expect(await first(a, a.slice(0, 10))).toBe(10);
        expect(await first(a.slice(0, 650))).toBe(660);
        expect(await first(a.slice(0, 1_999))).toBe(1_999);
        expect(await first([], [1n])).toBe(0);
    });

    it("names the first state section, in id order, whose group hash differs there", async () => {
        const b = changed(a, [42]);
        for (const section of [1, 2, 15]) {
            expect(await firstDifference(a, b, groupsDiffering(section).at)).toEqual({
                step: 42,
                group: groupName(section),
            });
        }
        expect(await firstDifference(a, b, groupsDiffering(null).at)).toEqual({
            step: 42,
            group: "no group: the group hashes are equal",
        });
        const both: GroupsAt = () => {
            const x = [...CORE, { id: 19, version: 1, hash: 1n }];
            const y = CORE.map((g) => (g.id === 1 ? g : { ...g, hash: 0n }));
            return Promise.resolve([groupBytes(x), groupBytes(y)]);
        };
        expect(await firstDifference(a, b, both)).toEqual({ step: 42, group: groupName(2) });
    });

    it("names a section by its version, or by one side lacking it", async () => {
        const b = changed(a, [3]);
        const version: GroupsAt = () =>
            Promise.resolve([
                groupBytes(CORE),
                groupBytes(CORE.map((g) => (g.id === 15 ? { ...g, version: 2 } : g))),
            ]);
        expect(await firstDifference(a, b, version)).toEqual({ step: 3, group: groupName(15) });
        const lacking: GroupsAt = () =>
            Promise.resolve([groupBytes(CORE), groupBytes(CORE.filter((g) => g.id !== 2))]);
        expect(await firstDifference(a, b, lacking)).toEqual({ step: 3, group: groupName(2) });
        const extra: GroupsAt = () =>
            Promise.resolve([
                groupBytes(CORE),
                groupBytes([...CORE, { id: 19, version: 1, hash: 0n }]),
            ]);
        expect(await firstDifference(a, b, extra)).toEqual({ step: 3, group: groupName(19) });
    });

    it("describes a difference by its step and group", () => {
        expect(describeDifference(null)).toBe("no difference");
        expect(describeDifference({ step: 12, group: groupName(1) })).toBe(
            "step 12, group core (section 1)",
        );
    });
});

describe("comparing two traces", () => {
    const hashes = hashRun(700);
    const reference = traceOut(HEADER, hashes);
    const none = groupsDiffering(null).at;

    it("finds equal traces equal", async () => {
        expect(await compareTraces(reference, traceOut(HEADER, hashes), none)).toEqual({
            difference: null,
            fields: [],
        });
    });

    it("names each TraceOut header field that differs", async () => {
        const changes: [string, Partial<Header>][] = [
            ["status", { status: 0 }],
            ["stop", { stop: 0 }],
            ["flags", { flags: 0 }],
            ["faultKind", { faultKind: 0 }],
            ["faultStep", { faultStep: 0 }],
            ["faultPhase", { faultPhase: 0 }],
            ["finalHash", { finalHash: HEADER.finalHash.map((b, n) => (n === 31 ? 0 : b)) }],
            ["finalHash", { finalHash: HEADER.finalHash.map((b, n) => (n === 0 ? 0 : b)) }],
        ];
        for (const [field, change] of changes) {
            const out = traceOut({ ...HEADER, ...change }, hashes);
            expect(await compareTraces(reference, out, none), field).toEqual({
                difference: null,
                fields: [field],
            });
        }
    });

    it("names the fields in TraceOut's order, and the first differing step", async () => {
        const out = traceOut(
            { ...HEADER, status: 0, finalHash: new Uint8Array(32), faultPhase: 9 },
            changed(hashes, [250]),
        );
        expect(await compareTraces(reference, out, groupsDiffering(2).at)).toEqual({
            difference: { step: 250, group: groupName(2) },
            fields: ["status", "faultPhase", "finalHash"],
        });
    });

    it("names steps run when one trace stops early", async () => {
        const out = traceOut(HEADER, hashes.slice(0, 599));
        expect(await compareTraces(reference, out, groupsDiffering(15).at)).toEqual({
            difference: { step: 599, group: groupName(15) },
            fields: ["stepsRun"],
        });
    });
});

describe("the matrix report", () => {
    it("gives one line per trace under a count of those that differ", () => {
        const report = matrixReport([
            {
                target: "chromium",
                runtime: "HeadlessChrome/156",
                id: "skeleton",
                comparison: { difference: null, fields: [] },
            },
            {
                target: "ios-wkwebview",
                runtime: "iPhone",
                id: "long",
                comparison: {
                    difference: { step: 660, group: groupName(1) },
                    fields: ["stepsRun", "finalHash"],
                },
            },
            {
                target: "workerd",
                runtime: "Cloudflare-Workers",
                id: "two-seat",
                comparison: { difference: { step: 3, group: groupName(15) }, fields: [] },
            },
            {
                target: "native-aarch64",
                runtime: "aarch64-apple-darwin",
                id: "stopped",
                comparison: { difference: null, fields: ["flags"] },
            },
        ]);
        expect(report).toBe(
            [
                "4 traces, 3 differ",
                "skeleton on chromium (HeadlessChrome/156): equal",
                "long on ios-wkwebview (iPhone): first differs at step 660, group core (section 1); differs in stepsRun, finalHash",
                "two-seat on workerd (Cloudflare-Workers): first differs at step 3, group seats (section 15)",
                "stopped on native-aarch64 (aarch64-apple-darwin): differs in flags",
            ].join("\n"),
        );
    });

    it("counts no differences when every trace is equal", () => {
        const equal = { difference: null, fields: [] };
        expect(matrixReport([])).toBe("0 traces, 0 differ");
        expect(
            matrixReport([
                { target: "node", runtime: "node v24", id: "a", comparison: equal },
                { target: "webkit", runtime: "Safari", id: "b", comparison: equal },
            ]),
        ).toBe(
            [
                "2 traces, 0 differ",
                "a on node (node v24): equal",
                "b on webkit (Safari): equal",
            ].join("\n"),
        );
    });
});

describe("the job format the page, the Worker and the apps share", () => {
    const recipe = JSON.parse(
        readFileSync(join(root, "harness/corpus/recipes/skeleton.json"), "utf8"),
    ) as TraceJob["recipe"];
    const tape = Uint8Array.from({ length: 0x8000 * 2 + 3 }, (_, n) => (n * 31 + 7) & 0xff);
    const jobs: TraceJob[] = [
        { id: "big", recipe, seed: 0xffff_ffff_ffff_ffffn, tape },
        { id: "small", recipe, seed: 7n, tape: Uint8Array.from([1, 2, 3]) },
        { id: "empty", recipe, seed: 0n, tape: new Uint8Array(0) },
    ];

    it("sends the seed as a decimal string and the tape as base64", () => {
        const page = toPageJobs(jobs);
        expect(page.map((j) => j.seed)).toEqual(["18446744073709551615", "7", "0"]);
        expect(page[1]?.tape).toBe("AQID");
        expect(page[2]?.tape).toBe("");
        expect(page[0]?.tape).toBe(Buffer.from(tape).toString("base64"));
        expect(page[0]?.recipe).toBe(recipe);
    });

    it("takes back the runtime and each result's status, TraceOut and group hashes", () => {
        const sent = toPageJobs(jobs);
        const back = fromPageRun(
            {
                runtime: "Mozilla/5.0 (iPhone)",
                results: sent.map((j, n) => ({
                    status: n,
                    out: j.tape,
                    groups: sent[(n + 1) % sent.length]?.tape ?? "",
                })),
            },
            "the page",
        );
        expect(back.runtime).toBe("Mozilla/5.0 (iPhone)");
        expect(back.results.map((r) => r.status)).toEqual([0, 1, 2]);
        expect(back.results.map((r) => [...r.out])).toEqual(jobs.map((j) => [...j.tape]));
        expect(back.results.map((r) => r.groups.length)).toEqual([3, 0, tape.length]);
    });

    it("turns a run's error into a throw naming where it failed", () => {
        expect(() =>
            fromPageRun({ runtime: "workerd", results: [], error: "no sim.wasm" }, "the worker"),
        ).toThrow("the worker failed: no sim.wasm");
        expect(() => fromPageRun({ runtime: "x", results: [], error: "" }, "the page")).toThrow(
            "the page failed: ",
        );
    });
});
