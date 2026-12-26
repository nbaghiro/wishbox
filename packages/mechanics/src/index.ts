// Compiles model-written modules to bytecode, server side.

export interface Diagnostic {
    readonly line: number;
    readonly message: string;
}

export interface Compiled {
    readonly bytecode: Uint8Array;
    readonly header: { readonly apiMajor: number };
    readonly diagnostics: readonly Diagnostic[];
}

export const API_MAJOR = 1;

// The canonical source text: LF line ends, no trailing spaces, one final newline.
export function canonicalise(source: string): string {
    const lines = source
        .replace(/\r\n?/g, "\n")
        .split("\n")
        .map((l) => l.trimEnd());
    while (lines.length > 0 && lines[lines.length - 1] === "") {
        lines.pop();
    }
    return lines.length === 0 ? "" : `${lines.join("\n")}\n`;
}

// Only the empty module compiles so far; any other source gives a diagnostic and no bytecode.
export function compile(source: string, apiMajor: number): Compiled {
    const header = { apiMajor };
    if (apiMajor !== API_MAJOR) {
        return {
            bytecode: new Uint8Array(),
            header,
            diagnostics: [{ line: 1, message: `API major ${String(apiMajor)} is unknown` }],
        };
    }
    if (canonicalise(source) !== "") {
        return {
            bytecode: new Uint8Array(),
            header,
            diagnostics: [{ line: 1, message: "the compiler accepts only an empty module yet" }],
        };
    }
    return { bytecode: Uint8Array.from([0x57, 0x42, 0x4d, 0x44, 1, 0]), header, diagnostics: [] };
}
