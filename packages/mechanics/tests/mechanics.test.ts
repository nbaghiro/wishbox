import { describe, expect, it } from "vitest";
import { API_MAJOR, canonicalise, compile } from "../src/index.ts";

describe("canonicalise", () => {
    it("uses LF line ends, drops trailing spaces and ends with one newline", () => {
        expect(canonicalise("a  \r\nb\rc\n\n\n")).toBe("a\nb\nc\n");
        expect(canonicalise(" \n\n")).toBe("");
    });
});

describe("compile", () => {
    it("compiles the empty module", () => {
        const out = compile("\n", API_MAJOR);
        expect(out.diagnostics).toEqual([]);
        expect(Array.from(out.bytecode.subarray(0, 4))).toEqual([0x57, 0x42, 0x4d, 0x44]);
    });

    it("gives a diagnostic for an unknown API major and for code it can't compile yet", () => {
        expect(compile("", 2).diagnostics).toHaveLength(1);
        const out = compile("let x = 1;", API_MAJOR);
        expect(out.bytecode.length).toBe(0);
        expect(out.diagnostics[0]?.line).toBe(1);
    });
});
