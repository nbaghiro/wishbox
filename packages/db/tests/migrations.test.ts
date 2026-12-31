// DAT-1 and build-plan.md 6.9: the migrations run up from an empty database and from the last
// snapshot, the database as the release before the newest migration left it, and both end at the
// same schema. Expand and contract means the newest migration keeps the rows already stored.

import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { migrations } from "../src/index.ts";
import { dropDatabase, scratchName, sweep } from "./scratch.ts";

const adminUrl = process.env["DATABASE_URL"] ?? "postgres://wishbox:wishbox@127.0.0.1:8473/wishbox";

const fromEmpty = scratchName("empty");
const fromSnapshot = scratchName("snapshot");

let admin: pg.Client;
const clients = new Map<string, pg.Client>();

function urlFor(name: string): string {
    const url = new URL(adminUrl);
    url.pathname = `/${name}`;
    return url.toString();
}

function client(name: string): pg.Client {
    const found = clients.get(name);
    if (found === undefined) {
        throw new Error(`no client for ${name}`);
    }
    return found;
}

async function apply(name: string, ids: readonly string[]): Promise<void> {
    const db = client(name);
    for (const migration of migrations.filter((m) => ids.includes(m.id))) {
        await db.query("begin");
        try {
            await db.query(migration.sql);
            await db.query("commit");
        } catch (error) {
            await db.query("rollback");
            throw error;
        }
    }
}

// The schema as the catalogue holds it, without the oids Postgres assigns per database.
async function schemaOf(name: string): Promise<Record<string, string[]>> {
    const db = client(name);
    const lines = async (text: string): Promise<string[]> =>
        (await db.query<{ line: string }>(text)).rows.map((r) => r.line).sort();
    return {
        columns: await lines(
            `select concat_ws(' ', table_name, column_name, data_type, udt_name, is_nullable,
                              column_default) as line
               from information_schema.columns where table_schema = 'public'`,
        ),
        constraints: await lines(
            `select concat_ws(' ', r.relname, c.contype, pg_get_constraintdef(c.oid)) as line
               from pg_constraint c join pg_class r on r.oid = c.conrelid
              where r.relnamespace = 'public'::regnamespace`,
        ),
        indexes: await lines(`select indexdef as line from pg_indexes where schemaname = 'public'`),
        security: await lines(
            `select concat_ws(' ', relname, relrowsecurity, relforcerowsecurity) as line
               from pg_class
              where relnamespace = 'public'::regnamespace and relkind in ('r', 'p')`,
        ),
        policies: await lines(
            `select concat_ws(' ', tablename, policyname, permissive, cmd, roles::text, qual,
                              with_check) as line
               from pg_policies where schemaname = 'public'`,
        ),
        functions: await lines(
            `select concat_ws(' ', p.proname, pg_get_function_identity_arguments(p.oid),
                              p.prosecdef) as line
               from pg_proc p where p.pronamespace = 'public'::regnamespace`,
        ),
        types: await lines(
            `select concat_ws(' ', t.typname, e.enumsortorder, e.enumlabel) as line
               from pg_enum e join pg_type t on t.oid = e.enumtypid
              where t.typnamespace = 'public'::regnamespace`,
        ),
    };
}

beforeAll(async () => {
    admin = new pg.Client({ connectionString: adminUrl });
    await admin.connect();
    await sweep(admin);
    for (const name of [fromEmpty, fromSnapshot]) {
        await admin.query(`create database ${name}`);
        const db = new pg.Client({ connectionString: urlFor(name) });
        await db.connect();
        clients.set(name, db);
    }
}, 60_000);

afterAll(async () => {
    try {
        for (const db of clients.values()) {
            await db.end();
        }
    } finally {
        for (const name of [fromEmpty, fromSnapshot]) {
            await dropDatabase(admin, name);
        }
        await admin.end();
    }
}, 60_000);

describe("migrations (build-plan.md 6.9)", () => {
    const ids = migrations.map((m) => m.id);
    const family = randomUUID();

    it("run up from an empty database, each in its own transaction", async () => {
        await apply(fromEmpty, ids);
        const tables = await client(fromEmpty).query(
            `select 1 from pg_class
              where relnamespace = 'public'::regnamespace and relkind in ('r', 'p')`,
        );
        expect(tables.rowCount).toBeGreaterThan(0);
    });

    it("run up from the last snapshot and keep its rows", async () => {
        expect(ids.length).toBeGreaterThan(1);
        await apply(fromSnapshot, ids.slice(0, -1));
        await client(fromSnapshot).query(
            `insert into families (id, region, plan, data_key_id)
             values ($1, 'ca', 'family', 'key-1')`,
            [family],
        );
        await apply(fromSnapshot, ids.slice(-1));
        const kept = await client(fromSnapshot).query<{ id: string }>("select id from families");
        expect(kept.rows.map((r) => r.id)).toEqual([family]);
    });

    it("end at the same schema from either start", async () => {
        const empty = await schemaOf(fromEmpty);
        const snapshot = await schemaOf(fromSnapshot);
        expect(empty["columns"]?.length).toBeGreaterThan(0);
        expect(snapshot).toEqual(empty);
    });
});
