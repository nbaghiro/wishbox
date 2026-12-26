// schema.wasm: the recipe operations the engine and the apps share, from JSON to the answer.

import type { Recipe } from "@wishbox/spec";
import { Instance, decoder, encoder } from "./wasm.ts";

const TO_BINARY = 1;
const VALIDATE = 2;
const HASH = 3;
const INDEX = 4;
const APPLY = 6;

export interface RecipeHashes {
    readonly sim: string;
    readonly look: string;
    readonly version: string;
}

export type RecipeOp =
    | { readonly op: "set"; readonly path: readonly unknown[]; readonly value: unknown }
    | {
          readonly op: "add";
          readonly path: readonly unknown[];
          readonly value: unknown;
          readonly after?: unknown;
      }
    | { readonly op: "remove"; readonly path: readonly unknown[] }
    | { readonly op: "module"; readonly id: string; readonly source: string };

let shared: Promise<Instance> | undefined;

function instance(): Promise<Instance> {
    shared ??= Instance.create("schema");
    return shared;
}

async function call(op: number, input: string): Promise<Uint8Array> {
    const wasm = await instance();
    const data = encoder.encode(input);
    wasm.write(wasm.call("schema_in_ptr", data.length), data);
    const status = wasm.call("schema_call", op);
    const out = wasm.read(wasm.call("schema_out_ptr"), wasm.call("schema_out_len"));
    if (status !== 0) {
        const parsed = JSON.parse(decoder.decode(out)) as { error?: string };
        throw new Error(parsed.error ?? "schema.wasm failed");
    }
    return out;
}

async function json<T>(op: number, input: string): Promise<T> {
    return JSON.parse(decoder.decode(await call(op, input))) as T;
}

export const Schema = {
    // The binary recipe spec/abi-v1.md 4 defines, which `load` takes.
    toBinary(recipe: Recipe): Promise<Uint8Array> {
        return call(TO_BINARY, JSON.stringify(recipe));
    },
    validate(recipe: Recipe): Promise<string[]> {
        return json(VALIDATE, JSON.stringify(recipe));
    },
    hash(recipe: Recipe): Promise<RecipeHashes> {
        return json(HASH, JSON.stringify(recipe));
    },
    index(recipe: Recipe): Promise<Record<string, number>> {
        return json(INDEX, JSON.stringify(recipe));
    },
    apply(recipe: Recipe, ops: readonly RecipeOp[]): Promise<Recipe> {
        return json(APPLY, JSON.stringify({ recipe, ops }));
    },
};
