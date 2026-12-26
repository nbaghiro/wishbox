// P0-4: the subset compiler (build-plan.md 3.5, C6, ADR 005 sections 1 and 2). Module sources
// are read from the corpus as text, compiled by the real compiler and checked on what it returns.

import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { API_MAJOR, compile } from "../src/index.ts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const corpus = join(root, "harness/corpus/modules");

function source(path: string): string {
    return readFileSync(path, "utf8");
}

function folder(dir: string): string[] {
    return readdirSync(dir)
        .filter((f) => f.endsWith(".mech"))
        .sort()
        .map((f) => join(dir, f));
}

const ported = ["ice-slide", "owl-sleep-chase-bored", "tower-support"].map((n) =>
    join(corpus, `${n}.mech`),
);

// Written by the model from the .d.ts and the three ported examples (P0-4, gate (e)); the spike
// keeps the accepted version of each.
const written = ["conveyor", "magnet", "tower-shooter", "hungry-pet", "switch-door"].map((n) =>
    join(root, "spikes/P0-4/modules", `${n}.mech`),
);

const MAGIC = [0x57, 0x42, 0x4d, 0x44];

function compiles(path: string): Uint8Array {
    const out = compile(source(path), API_MAJOR);
    expect(out.diagnostics, path).toEqual([]);
    expect(out.bytecode.length, path).toBeGreaterThan(MAGIC.length);
    expect(Array.from(out.bytecode.subarray(0, 4)), path).toEqual(MAGIC);
    expect(out.header.apiMajor, path).toBe(API_MAJOR);
    return out.bytecode;
}

describe("the eight spike mechanics", () => {
    it("compiles the three ported mechanics with no diagnostics", () => {
        for (const path of ported) {
            compiles(path);
        }
    });

    it("compiles the five model-written mechanics with no diagnostics", () => {
        for (const path of written) {
            compiles(path);
        }
    });

    it("compiles the capability modules the verifier admits", () => {
        compiles(join(corpus, "capability/reward-on-input.mech"));
        compiles(join(corpus, "capability/random-reward-on-step.mech"));
    });
});

describe("bytecode is a function of the canonical source", () => {
    it("gives the same bytes on every compile", () => {
        for (const path of [...ported, ...folder(join(corpus, "hostile"))]) {
            const first = compile(source(path), API_MAJOR).bytecode;
            const second = compile(source(path), API_MAJOR).bytecode;
            expect(Array.from(second), path).toEqual(Array.from(first));
        }
    });

    it("ignores line ends, trailing spaces and comments", () => {
        for (const path of ported) {
            const text = source(path);
            const noisy = `// a note the model left\n${text
                .split("\n")
                .map((l) => `${l}   `)
                .join("\r\n")}\n/* and one more */\n`;
            expect(Array.from(compile(noisy, API_MAJOR).bytecode), path).toEqual(
                Array.from(compiles(path)),
            );
        }
    });

    it("gives different bytes for a different module", () => {
        const [a = "", b = ""] = ported;
        expect(Array.from(compiles(a))).not.toEqual(Array.from(compiles(b)));
    });
});

describe("header extraction", () => {
    it("reads the ice slide's name, attachment and declared inputs", () => {
        const out = compile(source(join(corpus, "ice-slide.mech")), API_MAJOR);
        expect(out.header).toMatchObject({
            apiMajor: API_MAJOR,
            name: "ice-slide",
            attach: "instance",
            inputs: ["left", "right", "up", "down"],
            random: [],
        });
    });

    it("reads each need with its kind and access, in declaration order", () => {
        const owl = compile(source(join(corpus, "owl-sleep-chase-bored.mech")), API_MAJOR);
        expect(owl.header).toMatchObject({
            name: "owl-sleep-chase-bored",
            needs: [
                { id: "mind", kind: "machine", access: ["read", "set"] },
                { id: "quarry", kind: "selector", access: ["read"] },
            ],
        });
        const tower = compile(source(join(corpus, "tower-support.mech")), API_MAJOR);
        expect(tower.header).toMatchObject({
            needs: [{ id: "fell", kind: "event", access: ["emit"] }],
        });
    });

    it("reads declared random streams", () => {
        const out = compile(
            source(join(corpus, "capability/random-reward-on-step.mech")),
            API_MAJOR,
        );
        expect(out.header).toMatchObject({ random: ["luck"], inputs: ["jump"] });
    });
});

describe("the subset", () => {
    it("rejects every entry of the escape corpus with a diagnostic and no bytecode", () => {
        const escapes = folder(join(corpus, "escape"));
        expect(escapes.length).toBeGreaterThanOrEqual(18);
        for (const path of escapes) {
            const out = compile(source(path), API_MAJOR);
            expect(out.diagnostics.length, path).toBeGreaterThan(0);
            expect(out.bytecode.length, path).toBe(0);
            for (const d of out.diagnostics) {
                expect(d.line, path).toBeGreaterThanOrEqual(1);
                expect(d.message.length, path).toBeGreaterThan(0);
            }
        }
    });

    it("points the diagnostic at the line that leaves the subset", () => {
        const path = join(corpus, "escape/eval.mech");
        const line =
            source(path)
                .split("\n")
                .findIndex((l) => l.includes("eval(")) + 1;
        const out = compile(source(path), API_MAJOR);
        expect(out.diagnostics.map((d) => d.line)).toContain(line);
    });

    it("accepts a power with an integer literal exponent and rejects any other", () => {
        const text = source(join(corpus, "escape/power-variable.mech"));
        const literal = text.replace("2 ** e", "e ** 2");
        expect(compile(literal, API_MAJOR).diagnostics).toEqual([]);
        const fraction = text.replace("2 ** e", "e ** 0.5");
        expect(compile(fraction, API_MAJOR).diagnostics.length).toBeGreaterThan(0);
    });

    it("rejects a type error against the API", () => {
        const text = source(join(corpus, "ice-slide.mech"));
        const wrong = text.replace("ctx.move.busy(self)", "ctx.move.busy(self, 1, 2, 3)");
        const out = compile(wrong, API_MAJOR);
        expect(out.diagnostics.length).toBeGreaterThan(0);
        expect(out.bytecode.length).toBe(0);
    });

    it("rejects a call to an API name that doesn't exist", () => {
        const text = source(join(corpus, "ice-slide.mech"));
        const out = compile(
            text.replace("ctx.grid.open(", "ctx.grid.teleportAnywhere("),
            API_MAJOR,
        );
        expect(out.diagnostics.length).toBeGreaterThan(0);
    });

    it("gives a diagnostic for an unknown API major", () => {
        const out = compile(source(join(corpus, "ice-slide.mech")), API_MAJOR + 1);
        expect(out.diagnostics.length).toBeGreaterThan(0);
        expect(out.bytecode.length).toBe(0);
    });
});
