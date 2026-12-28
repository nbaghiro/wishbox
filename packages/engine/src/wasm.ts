/// <reference lib="dom" preserve="true" />
// Loads the four wasm builds and gives typed access to their exports and memory.

export type Build = "sim" | "review" | "render" | "schema";

type Export = (...args: (number | bigint)[]) => number | bigint;

function location(build: Build): URL {
    switch (build) {
        case "sim":
            return new URL("../dist/sim.wasm", import.meta.url);
        case "review":
            return new URL("../dist/review.wasm", import.meta.url);
        case "render":
            return new URL("../dist/render.wasm", import.meta.url);
        case "schema":
            return new URL("../dist/schema.wasm", import.meta.url);
    }
}

const modules = new Map<Build, Promise<WebAssembly.Module>>();

async function bytes(url: URL): Promise<Uint8Array<ArrayBuffer>> {
    if (url.protocol === "file:") {
        const { readFile } = await import("node:fs/promises");
        return new Uint8Array(await readFile(url));
    }
    const response = await fetch(url);
    if (!response.ok) {
        throw new Error(`fetching ${url.href} gave ${String(response.status)}`);
    }
    return new Uint8Array(await response.arrayBuffer());
}

// Gives the loader a build's wasm, compiled or as bytes, in place of fetching it: workerd takes
// wasm only as a module binding and refuses to compile bytes.
export function provideBuild(
    build: Build,
    wasm: WebAssembly.Module | Uint8Array<ArrayBuffer>,
): void {
    modules.set(
        build,
        wasm instanceof WebAssembly.Module ? Promise.resolve(wasm) : WebAssembly.compile(wasm),
    );
}

function compiled(build: Build): Promise<WebAssembly.Module> {
    const found = modules.get(build);
    if (found !== undefined) {
        return found;
    }
    const module = bytes(location(build)).then((b) => WebAssembly.compile(b));
    modules.set(build, module);
    return module;
}

// One instance of a build: its exports by name and views of its memory.
export class Instance {
    readonly #exports: WebAssembly.Exports;
    readonly #memory: WebAssembly.Memory;

    private constructor(exports: WebAssembly.Exports) {
        const memory = exports["memory"];
        if (!(memory instanceof WebAssembly.Memory)) {
            throw new Error("the wasm build exports no memory");
        }
        this.#exports = exports;
        this.#memory = memory;
    }

    static async create(build: Build): Promise<Instance> {
        const instance = await WebAssembly.instantiate(await compiled(build), {});
        return new Instance(instance.exports);
    }

    #fn(name: string): Export {
        const value = this.#exports[name];
        if (typeof value !== "function") {
            throw new Error(`the wasm build has no export ${name}`);
        }
        return value as Export;
    }

    call(name: string, ...args: (number | bigint)[]): number {
        return Number(this.#fn(name)(...args)) >>> 0;
    }

    callBig(name: string, ...args: (number | bigint)[]): bigint {
        return BigInt.asUintN(64, BigInt(this.#fn(name)(...args)));
    }

    read(ptr: number, length: number): Uint8Array {
        return new Uint8Array(this.#memory.buffer, ptr, length).slice();
    }

    write(ptr: number, data: Uint8Array): void {
        new Uint8Array(this.#memory.buffer, ptr, data.length).set(data);
    }

    // The region table (spec/abi-v1.md 3.2): each region's pointer and capacity by id.
    regions(): Map<number, { ptr: number; capacity: number }> {
        const table = this.call("regions_ptr");
        const header = new DataView(this.#memory.buffer, table, 32);
        const count = header.getUint16(6, true);
        const view = new DataView(this.#memory.buffer, table + 32, count * 12);
        const found = new Map<number, { ptr: number; capacity: number }>();
        for (let n = 0; n < count; n += 1) {
            found.set(view.getUint16(n * 12, true), {
                ptr: view.getUint32(n * 12 + 4, true),
                capacity: view.getUint32(n * 12 + 8, true),
            });
        }
        return found;
    }
}

export const encoder = new TextEncoder();
export const decoder = new TextDecoder();
