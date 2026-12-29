// The migrations drizzle-kit keeps in ../migrations, in its journal's order. `pnpm migrate`
// applies the pending ones and records each in drizzle.migrations; `pnpm migrations:generate`
// writes the next one from schema.ts.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { is } from "drizzle-orm";
import { getTableConfig, PgTable } from "drizzle-orm/pg-core";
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

function keys(record: Record<string, unknown>, field: string): string[] {
    const value = record[field];
    return isRecord(value) ? Object.keys(value) : [];
}

// What a table must agree on between schema.ts and the snapshot drizzle-kit wrote with the newest
// migration: its columns and their nullability, keys, indexes, checks and policies.
function declared(table: PgTable): string[] {
    const config = getTableConfig(table);
    return [
        ...config.columns.map((c) => `column ${c.name} ${c.notNull ? "not null" : "null"}`),
        ...config.columns.flatMap((c) =>
            c.isUnique && c.uniqueName !== undefined ? [`unique ${c.uniqueName}`] : [],
        ),
        ...config.uniqueConstraints.map((u) => `unique ${u.getName() ?? ""}`),
        ...config.primaryKeys.map((k) => `primary key ${k.getName()}`),
        ...config.foreignKeys.map((k) => `foreign key ${k.getName()}`),
        ...config.indexes.map((i) => `index ${i.config.name ?? ""}`),
        ...config.checks.map((c) => `check ${c.name}`),
        ...config.policies.map((p) => `policy ${p.name}`),
    ].sort();
}

function recorded(table: Record<string, unknown>): string[] {
    const columns = isRecord(table["columns"]) ? table["columns"] : {};
    return [
        ...Object.values(columns).map((c) =>
            isRecord(c) ? `column ${String(c["name"])} ${c["notNull"] ? "not null" : "null"}` : "",
        ),
        ...keys(table, "uniqueConstraints").map((n) => `unique ${n}`),
        ...keys(table, "compositePrimaryKeys").map((n) => `primary key ${n}`),
        ...keys(table, "foreignKeys").map((n) => `foreign key ${n}`),
        ...keys(table, "indexes").map((n) => `index ${n}`),
        ...keys(table, "checkConstraints").map((n) => `check ${n}`),
        ...keys(table, "policies").map((n) => `policy ${n}`),
    ].sort();
}

// A change to schema.ts without the migration drizzle-kit generates for it fails here, when the
// package loads, rather than reaching a database.
function checkSnapshot(index: number): void {
    const snapshot = read(join("meta", `${String(index).padStart(4, "0")}_snapshot.json`));
    const tables = isRecord(snapshot["tables"]) ? snapshot["tables"] : {};
    const inSchema = Object.values(schema).filter((value) => is(value, PgTable));
    const drift: string[] = [];
    for (const table of inSchema) {
        const name = getTableConfig(table).name;
        const stored = tables[`public.${name}`];
        const want = declared(table).join("; ");
        const have = isRecord(stored) ? recorded(stored).join("; ") : "missing";
        if (want !== have) {
            drift.push(`${name}: schema.ts has ${want}; the migrations have ${have}`);
        }
    }
    if (inSchema.length !== Object.keys(tables).length) {
        drift.push(
            `schema.ts has ${String(inSchema.length)} tables; the migrations have ${String(Object.keys(tables).length)}`,
        );
    }
    if (drift.length > 0) {
        throw new Error(`run pnpm migrations:generate: ${drift.join("\n")}`);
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
