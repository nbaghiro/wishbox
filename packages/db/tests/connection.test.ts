// DAT-1 and eng 9.1: withFamily keeps a family to its own rows over the connection the local
// stack configures (infra/compose.yaml), whose user owns the database. Isolation can't rest on a
// role that something outside the package has to create.

import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type * as Db from "../src/index.ts";
import { dropDatabase, scratchName, sweep } from "./scratch.ts";

const adminUrl = process.env["DATABASE_URL"] ?? "postgres://wishbox:wishbox@127.0.0.1:8473/wishbox";

const database = scratchName("conn");
const families = [randomUUID(), randomUUID()] as const;

let admin: pg.Client;
let owner: pg.Client;
let pkg: typeof Db;

beforeAll(async () => {
    admin = new pg.Client({ connectionString: adminUrl });
    await admin.connect();
    await sweep(admin);
    await admin.query(`create database ${database}`);
    const url = new URL(adminUrl);
    url.pathname = `/${database}`;
    owner = new pg.Client({ connectionString: url.toString() });
    await owner.connect();

    process.env["DATABASE_URL"] = url.toString();
    pkg = await import("../src/index.ts");
    for (const migration of pkg.migrations) {
        await owner.query(migration.sql);
    }
    for (const family of families) {
        await owner.query(
            `insert into families (id, region, plan, data_key_id)
             values ($1, 'ca', 'family', 'key-1')`,
            [family],
        );
        const child = await owner.query<{ id: string }>(
            "insert into children (family_id) values ($1) returning id",
            [family],
        );
        await owner.query("insert into games (family_id, child_id) values ($1, $2)", [
            family,
            child.rows[0]?.id,
        ]);
    }
}, 60_000);

afterAll(async () => {
    try {
        await owner.end();
    } finally {
        await dropDatabase(admin, database);
        await admin.end();
    }
}, 60_000);

describe("withFamily over the configured connection", () => {
    it("reads only the current family's rows", async () => {
        for (const family of families) {
            const games = await pkg.withFamily(family, (tx) =>
                tx.execute("select family_id from games"),
            );
            expect(games.rows.map((r) => r["family_id"])).toEqual([family]);
            const own = await pkg.withFamily(family, (tx) => tx.execute("select id from families"));
            expect(own.rows.map((r) => r["id"])).toEqual([family]);
        }
    });

    it("runs as a role that is no superuser, can't bypass row-level security and owns no table", async () => {
        const role = await pkg.withFamily(families[0], (tx) =>
            tx.execute(
                `select r.rolsuper, r.rolbypassrls,
                        exists (select 1 from pg_class c where c.relowner = r.oid
                                   and c.relnamespace = 'public'::regnamespace) as owns
                   from pg_roles r where r.rolname = current_user`,
            ),
        );
        expect(role.rows).toEqual([{ rolsuper: false, rolbypassrls: false, owns: false }]);
    });

    it("can't write a row into another family", async () => {
        const [a, b] = families;
        await expect(
            pkg.withFamily(a, (tx) =>
                tx.execute("insert into deletion_requests (family_id) values ($1)", [b]),
            ),
        ).rejects.toMatchObject({ code: "42501" });
    });
});
