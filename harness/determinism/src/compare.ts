// Reading what a trace writes (spec/abi-v1.md 9.3, 11.6) and comparing two traces at the steps the
// matrix checks (build-plan.md 6.7), down to the first differing step and state section.

import type { Target } from "./index.ts";

export interface TraceOut {
    readonly status: number;
    readonly stepsRun: number;
    readonly stop: number;
    readonly flags: number;
    readonly faultKind: number;
    readonly faultStep: number;
    readonly faultPhase: number;
    readonly reserved: Uint8Array;
    readonly finalHash: Uint8Array;
    readonly hashes: readonly bigint[];
}

const HEADER = 56;

export function readTraceOut(bytes: Uint8Array): TraceOut {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const stepsRun = view.getUint32(4, true);
    const size = HEADER + 8 * stepsRun;
    if (bytes.length !== size) {
        throw new Error(
            `a TraceOut of ${String(stepsRun)} steps is ${String(size)} bytes, got ${String(bytes.length)}`,
        );
    }
    const hashes: bigint[] = [];
    for (let n = 0; n < stepsRun; n += 1) {
        hashes.push(view.getBigUint64(HEADER + 8 * n, true));
    }
    return {
        status: view.getUint32(0, true),
        stepsRun,
        stop: view.getUint8(8),
        flags: view.getUint8(9),
        faultKind: view.getUint16(10, true),
        faultStep: view.getUint32(12, true),
        faultPhase: view.getUint8(16),
        reserved: bytes.slice(17, 24),
        finalHash: bytes.slice(24, HEADER),
        hashes,
    };
}

// spec/abi-v1.md 9.2: the state sections, section 1 first.
const SECTIONS: readonly string[] = [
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

export function groupName(id: number): string {
    return `${SECTIONS[id - 1] ?? "unknown"} (section ${String(id)})`;
}

export interface HashGroup {
    readonly id: number;
    readonly version: number;
    readonly hash: bigint;
}

// A u32 count and a reserved u32, then 16 bytes per section: id u16, version u16, reserved u32,
// g u64.
export function readHashGroups(bytes: Uint8Array): HashGroup[] {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const count = view.getUint32(0, true);
    const size = 8 + 16 * count;
    if (bytes.length !== size) {
        throw new Error(
            `${String(count)} hash groups are ${String(size)} bytes, got ${String(bytes.length)}`,
        );
    }
    const groups: HashGroup[] = [];
    for (let at = 8; at < size; at += 16) {
        groups.push({
            id: view.getUint16(at, true),
            version: view.getUint16(at + 2, true),
            hash: view.getBigUint64(at + 8, true),
        });
    }
    return groups;
}

function differingGroup(a: readonly HashGroup[], b: readonly HashGroup[]): string {
    const ids = [...new Set([...a, ...b].map((g) => g.id))].sort((x, y) => x - y);
    const found = ids.find((id) => {
        const x = a.find((g) => g.id === id);
        const y = b.find((g) => g.id === id);
        return x?.version !== y?.version || x?.hash !== y?.hash;
    });
    return found === undefined ? "no group: the group hashes are equal" : groupName(found);
}

// Gives both sides' `hash_groups` bytes after `step`.
export type GroupsAt = (step: number) => Promise<readonly [Uint8Array, Uint8Array]>;

export interface Difference {
    readonly step: number;
    readonly group: string;
}

const EVERY_STEP = 600;
const STRIDE = 60;

function firstStep(a: readonly bigint[], b: readonly bigint[]): number | null {
    const last = Math.max(a.length, b.length) - 1;
    for (let step = 0; step <= last; step += step < EVERY_STEP ? 1 : STRIDE) {
        if (a[step] !== b[step]) {
            return step;
        }
    }
    return a[last] === b[last] ? null : last;
}

// Every step for the first 600, then every 60th, and the last; a difference names the step and
// the first state section whose group hash differs there.
export async function firstDifference(
    a: readonly bigint[],
    b: readonly bigint[],
    groupsAt: GroupsAt,
): Promise<Difference | null> {
    const step = firstStep(a, b);
    if (step === null) {
        return null;
    }
    const [x, y] = await groupsAt(step);
    return { step, group: differingGroup(readHashGroups(x), readHashGroups(y)) };
}

export function describeDifference(difference: Difference | null): string {
    return difference === null
        ? "no difference"
        : `step ${String(difference.step)}, group ${difference.group}`;
}

export interface Comparison {
    readonly difference: Difference | null;
    readonly fields: readonly string[];
}

const FIELDS = [
    "status",
    "stepsRun",
    "stop",
    "flags",
    "faultKind",
    "faultStep",
    "faultPhase",
] as const;

// The first differing step, and each TraceOut header field that differs, in TraceOut's order.
export async function compareTraces(
    reference: TraceOut,
    out: TraceOut,
    groupsAt: GroupsAt,
): Promise<Comparison> {
    const fields: string[] = FIELDS.filter((field) => reference[field] !== out[field]);
    if (!Buffer.from(reference.finalHash).equals(out.finalHash)) {
        fields.push("finalHash");
    }
    return { difference: await firstDifference(reference.hashes, out.hashes, groupsAt), fields };
}

export interface Compared {
    readonly target: Target;
    readonly runtime: string;
    readonly id: string;
    readonly comparison: Comparison;
}

function differs(comparison: Comparison): boolean {
    return comparison.difference !== null || comparison.fields.length > 0;
}

function line({ target, runtime, id, comparison }: Compared): string {
    const parts: string[] = [];
    if (comparison.difference !== null) {
        parts.push(`first differs at ${describeDifference(comparison.difference)}`);
    }
    if (comparison.fields.length > 0) {
        parts.push(`differs in ${comparison.fields.join(", ")}`);
    }
    return `${id} on ${target} (${runtime}): ${parts.length === 0 ? "equal" : parts.join("; ")}`;
}

// One line per trace, under a count of the traces that differ from the reference.
export function matrixReport(compared: readonly Compared[]): string {
    const count = compared.filter((c) => differs(c.comparison)).length;
    return [
        `${String(compared.length)} traces, ${String(count)} differ`,
        ...compared.map(line),
    ].join("\n");
}
