// The migrations drizzle-kit keeps in ../migrations, in its journal's order. `pnpm migrate`
// applies the pending ones and records each in drizzle.migrations; `pnpm migrations:generate`
// writes the next one from schema.ts.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { generateDrizzleJson } from "drizzle-kit/api";
import type { Migration } from "./index.ts";
import * as schema from "./schema.ts";

const folder = join(import.meta.dirname, "..", "migrations");

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

function read(path: string): Record<string, unknown> {
    const parsed: unknown = JSON.parse(readFileSync(join(folder, path), "utf8"));
    if (!isRecord(parsed)) {
        throw new Error(`migrations/${path} isn't a JSON object`);
    }
    return parsed;
}

// The snapshot drizzle-kit would write for schema.ts now, as JSON stores it, so keys it leaves
// undefined are absent as they are in the files.
function fromSchema(): Record<string, unknown> {
    const parsed: unknown = JSON.parse(JSON.stringify(generateDrizzleJson(schema)));
    return isRecord(parsed) ? parsed : {};
}

// A change to schema.ts without the migration drizzle-kit generates for it fails here, when the
// package loads, rather than reaching a database. Everything but the snapshot's own ids must
// match: tables with their columns, types, defaults, keys, foreign-key actions, indexes, checks
// and policies, and the enums with their values in order.
function checkSnapshot(index: number): void {
    const stored = read(join("meta", `${String(index).padStart(4, "0")}_snapshot.json`));
    const wanted = fromSchema();
    const drift = Object.keys({ ...stored, ...wanted }).filter(
        (section) =>
            section !== "id" &&
            section !== "prevId" &&
            !isDeepStrictEqual(stored[section], wanted[section]),
    );
    if (drift.length > 0) {
        throw new Error(
            `run pnpm migrations:generate: schema.ts and the migrations differ in ${drift.join(", ")}`,
        );
    }
}

function load(): Migration[] {
    const entries = read(join("meta", "_journal.json"))["entries"];
    if (!Array.isArray(entries)) {
        throw new Error("migrations/meta/_journal.json has no entries");
    }
    const ids = entries.map((entry: unknown) => {
        if (!isRecord(entry) || typeof entry["tag"] !== "string") {
            throw new Error("a journal entry has no tag");
        }
        return entry["tag"];
    });
    checkSnapshot(ids.length - 1);
    return ids.map((id) => ({ id, sql: readFileSync(join(folder, `${id}.sql`), "utf8") }));
}

export const schemaMigrations: readonly Migration[] = load();
