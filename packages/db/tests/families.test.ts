// DAT-1: the schema of eng 9.1 and live-play.md 3.2 under row-level security, read straight from
// Postgres. The checks use their own SQL through `pg` and share nothing with the package's
// queries; only `migrations` and `withFamily` come from the package under test.

import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type * as Db from "../src/index.ts";
import { dropDatabase, dropRole, scratchName, sweep } from "./scratch.ts";

const adminUrl = process.env["DATABASE_URL"] ?? "postgres://wishbox:wishbox@127.0.0.1:8473/wishbox";

const familyTables = [
    "children",
    "games",
    "versions",
    "version_blobs",
    "version_traits",
    "turns",
    "turn_events",
    "shares",
    "deletion_requests",
    "play_cards",
    "friend_invites",
    "blocks",
] as const;

// live-play.md 3.2: link tables carry ids, states, times and fixed-list reasons only.
const linkColumns: Readonly<Record<string, readonly string[]>> = {
    friendships: [
        "id",
        "child_a",
        "family_a",
        "child_b",
        "family_b",
        "state",
        "approved_a_by",
        "approved_a_at",
        "approved_b_by",
        "approved_b_at",
        "ended_at",
        "ended_reason",
        "created_at",
    ],
    friend_reports: [
        "id",
        "reporter_family",
        "reporter_child",
        "subject_family",
        "subject_child",
        "session_id",
        "reason",
        "guardian_note_enc",
        "state",
        "decision",
        "moderator",
        "created_at",
        "closed_at",
    ],
    sessions: [
        "id",
        "room_id",
        "game_version_id",
        "engine_build",
        "input_delay_steps",
        "confirm_deadline_steps",
        "started_at",
        "ended_at",
        "end_reason",
    ],
    session_seats: ["session_id", "seat", "family_id", "child_id", "friendship_id", "result"],
};
const linkTables = Object.keys(linkColumns);

const singleFamily = /\bfamily_id\b[\s\S]*current_setting\('app\.family'/;
const appFamily = /current_setting\('app\.family'/;

interface Column {
    name: string;
    nullable: boolean;
    hasDefault: boolean;
    dataType: string;
    udt: string;
}

interface Policy {
    table: string;
    name: string;
    permissive: string;
    cmd: string;
    qual: string | null;
    check: string | null;
}

type Row = Record<string, unknown>;

const database = scratchName("families");
const probe = scratchName("probe");
const probePassword = randomUUID();

let admin: pg.Client;
let owner: pg.Client;
let reader: pg.Client;
let pkg: typeof Db;

// Family d has a child and a play card but no friendship, for the attempts to make one alone.
const families = { a: randomUUID(), b: randomUUID(), c: randomUUID(), d: randomUUID() };
type Family = keyof typeof families;
const seeded = new Map<string, Map<Family, Row[]>>();

function urlFor(user: string, password: string, name: string): string {
    const url = new URL(adminUrl);
    url.username = user;
    url.password = password;
    url.pathname = `/${name}`;
    return url.toString();
}

async function columnsOf(table: string): Promise<Column[]> {
    const result = await owner.query<{
        column_name: string;
        is_nullable: string;
        column_default: string | null;
        is_identity: string;
        is_generated: string;
        data_type: string;
        udt_name: string;
    }>(
        `select column_name, is_nullable, column_default, is_identity, is_generated, data_type, udt_name
           from information_schema.columns
          where table_schema = 'public' and table_name = $1
          order by ordinal_position`,
        [table],
    );
    return result.rows.map((c) => ({
        name: c.column_name,
        nullable: c.is_nullable === "YES",
        hasDefault:
            c.column_default !== null || c.is_identity === "YES" || c.is_generated !== "NEVER",
        dataType: c.data_type,
        udt: c.udt_name,
    }));
}

async function foreignKeys(table: string): Promise<Map<string, string>> {
    const result = await owner.query<{ column: string; target: string }>(
        `select a.attname as column, target.relname as target
           from pg_constraint c
           join pg_class source on source.oid = c.conrelid
           join pg_class target on target.oid = c.confrelid
           join lateral unnest(c.conkey) as k(attnum) on true
           join pg_attribute a on a.attrelid = source.oid and a.attnum = k.attnum
          where c.contype = 'f' and source.relname = $1
            and source.relnamespace = 'public'::regnamespace`,
        [table],
    );
    return new Map(result.rows.map((r) => [r.column, r.target]));
}

async function filler(column: Column): Promise<string> {
    if (column.dataType === "USER-DEFINED") {
        const labels = await owner.query<{ enumlabel: string }>(
            `select e.enumlabel from pg_enum e join pg_type t on t.oid = e.enumtypid
              where t.typname = $1 order by e.enumsortorder limit 1`,
            [column.udt],
        );
        const label = labels.rows[0]?.enumlabel;
        if (label !== undefined) {
            return label;
        }
    }
    switch (column.udt) {
        case "uuid":
            return randomUUID();
        case "int2":
        case "int4":
        case "int8":
        case "numeric":
        case "float4":
        case "float8":
            return "0";
        case "bool":
            return "false";
        case "json":
        case "jsonb":
            return "{}";
        case "timestamptz":
        case "timestamp":
        case "date":
            return new Date().toISOString();
        case "bytea":
            return "\\x00";
        default:
            return column.dataType === "ARRAY" ? "{}" : `seed-${randomUUID()}`;
    }
}

// Inserts one row as the database owner, which RLS doesn't apply to. Columns the specs name are
// given; any other required column is filled from its type, or from this family's seeded row of
// the table it references.
async function seed(table: string, family: Family, given: Row): Promise<Row> {
    const columns = await columnsOf(table);
    if (columns.length === 0) {
        throw new Error(`table ${table} does not exist`);
    }
    const keys = await foreignKeys(table);
    const values: Row = {};
    for (const column of columns) {
        if (column.name in given) {
            values[column.name] = given[column.name];
            continue;
        }
        if (column.nullable || column.hasDefault) {
            continue;
        }
        const target = keys.get(column.name);
        if (target !== undefined) {
            const parent = seeded.get(target)?.get(family)?.[0];
            if (parent === undefined) {
                throw new Error(`${table}.${column.name} needs a seeded ${target} row`);
            }
            values[column.name] = target === "families" ? families[family] : parent["id"];
            continue;
        }
        values[column.name] = await filler(column);
    }
    const names = Object.keys(values);
    const result = await owner.query<Row>(
        `insert into ${table} (${names.join(", ")})
         values (${names.map((_, i) => `$${String(i + 1)}`).join(", ")}) returning *`,
        names.map((n) => values[n]),
    );
    const row = result.rows[0];
    if (row === undefined) {
        throw new Error(`insert into ${table} returned nothing`);
    }
    const byFamily = seeded.get(table) ?? new Map<Family, Row[]>();
    byFamily.set(family, [...(byFamily.get(family) ?? []), row]);
    seeded.set(table, byFamily);
    return row;
}

function only(table: string, family: Family): Row {
    const row = seeded.get(table)?.get(family)?.[0];
    if (row === undefined) {
        throw new Error(`no seeded ${table} row for family ${family}`);
    }
    return row;
}

async function asFamily(family: Family, text: string, params: unknown[] = []): Promise<Row[]> {
    await reader.query("begin");
    try {
        await reader.query("set local role wishbox_family");
        await reader.query("select set_config('app.family', $1, true)", [families[family]]);
        const result = await reader.query<Row>(text, params);
        return result.rows;
    } finally {
        await reader.query("rollback");
    }
}

type Outcome = { ok: true; rows: Row[] } | { ok: false; code: string };

// Runs statements as wishbox_family in one transaction that is rolled back at the end, each under
// a savepoint so a refused statement leaves the rest of the attempt running.
async function inFamily<T>(
    family: Family,
    run: (query: (text: string, params?: unknown[]) => Promise<Outcome>) => Promise<T>,
): Promise<T> {
    await reader.query("begin");
    try {
        await reader.query("set local role wishbox_family");
        await reader.query("select set_config('app.family', $1, true)", [families[family]]);
        return await run(async (text, params = []) => {
            await reader.query("savepoint attempt");
            try {
                const result = await reader.query<Row>(text, params);
                await reader.query("release savepoint attempt");
                return { ok: true, rows: result.rows };
            } catch (error) {
                await reader.query("rollback to savepoint attempt");
                const code: unknown = error instanceof Error && "code" in error ? error.code : "";
                return { ok: false, code: String(code) };
            }
        });
    } finally {
        await reader.query("rollback");
    }
}

// Refused means the statement failed for want of a right, or did nothing. An integrity error
// would mean the attempt got past the policies and only hit a key, so it doesn't count.
function expectRefused(outcome: Outcome, what: string): void {
    if (outcome.ok) {
        expect(outcome.rows, what).toEqual([]);
    } else {
        expect(outcome.code.startsWith("23"), `${what} failed with ${outcome.code}`).toBe(false);
    }
}

function sessionOf(x: Family, y: Family): unknown {
    const seats = [...(seeded.get("session_seats")?.values() ?? [])].flat();
    const ofX = new Set(
        seats.filter((s) => s["family_id"] === families[x]).map((s) => s["session_id"]),
    );
    const shared = seats.find((s) => s["family_id"] === families[y] && ofX.has(s["session_id"]));
    if (shared === undefined) {
        throw new Error(`no seeded session seats ${x} with ${y}`);
    }
    return shared["session_id"];
}

async function seedAll(): Promise<void> {
    for (const family of ["a", "b", "c"] as const) {
        await seed("families", family, { id: families[family] });
        await seed("children", family, { family_id: families[family] });
        const child = only("children", family)["id"];
        await seed("games", family, { family_id: families[family], child_id: child });
        const game = only("games", family)["id"];
        await seed("versions", family, { family_id: families[family], game_id: game, n: "1" });
        const version = only("versions", family)["id"];
        await seed("turns", family, {
            family_id: families[family],
            child_id: child,
            game_id: game,
            request_id: randomUUID(),
        });
        await seed("version_blobs", family, { family_id: families[family] });
        await seed("version_traits", family, { family_id: families[family] });
        await seed("turn_events", family, { family_id: families[family], seq: "0" });
        await seed("shares", family, { family_id: families[family], version_id: version });
        await seed("deletion_requests", family, { family_id: families[family] });
        await seed("play_cards", family, { family_id: families[family], child_id: child });
        await seed("friend_invites", family, {
            family_id: families[family],
            child_id: child,
            code_hash: randomUUID(),
        });
    }
    await seed("families", "d", { id: families.d });
    await seed("children", "d", { family_id: families.d });
    await seed("play_cards", "d", {
        family_id: families.d,
        child_id: only("children", "d")["id"],
    });
    const child = (f: Family): unknown => only("children", f)["id"];
    await seed("blocks", "a", {
        family_id: families.a,
        child_id: child("a"),
        blocked_child_id: child("c"),
    });
    await seed("blocks", "b", {
        family_id: families.b,
        child_id: child("b"),
        blocked_child_id: child("c"),
    });
    await seed("blocks", "c", {
        family_id: families.c,
        child_id: child("c"),
        blocked_child_id: child("a"),
    });

    // live-play.md 3.2 and 3.3: one row per pair, a < b by child id, active once both grown-ups
    // approved.
    const friendship = async (x: Family, y: Family, state: string): Promise<Row> => {
        const [first, second] = String(child(x)) < String(child(y)) ? [x, y] : [y, x];
        const at = new Date().toISOString();
        return seed("friendships", x, {
            child_a: child(first),
            family_a: families[first],
            child_b: child(second),
            family_b: families[second],
            state,
            approved_a_by: randomUUID(),
            approved_a_at: at,
            approved_b_by: randomUUID(),
            approved_b_at: at,
            ...(state === "ended" ? { ended_at: at, ended_reason: "revoked" } : {}),
        });
    };
    const ab = await friendship("a", "b", "active");
    const bc = await friendship("b", "c", "active");
    await friendship("a", "c", "ended");

    const room = async (x: Family, y: Family, link: Row): Promise<void> => {
        const session = await seed("sessions", x, {
            game_version_id: only("versions", x)["id"],
            started_at: new Date().toISOString(),
        });
        await seed("session_seats", x, {
            session_id: session["id"],
            seat: "0",
            family_id: families[x],
            child_id: child(x),
        });
        await seed("session_seats", y, {
            session_id: session["id"],
            seat: "1",
            family_id: families[y],
            child_id: child(y),
            friendship_id: link["id"],
        });
    };
    await room("a", "b", ab);
    await room("b", "c", bc);

    await seed("friend_reports", "a", {
        reporter_family: families.a,
        reporter_child: child("a"),
        subject_family: families.b,
        subject_child: child("b"),
    });
    await seed("friend_reports", "b", {
        reporter_family: families.b,
        reporter_child: child("b"),
        subject_family: families.c,
        subject_child: child("c"),
    });
}

beforeAll(async () => {
    admin = new pg.Client({ connectionString: adminUrl });
    await admin.connect();
    await sweep(admin);
    await admin.query(`create database ${database}`);
    await admin.query(
        `create role ${probe} login nosuperuser nobypassrls password '${probePassword}'`,
    );

    const adminUser = new URL(adminUrl);
    owner = new pg.Client({
        connectionString: urlFor(
            decodeURIComponent(adminUser.username),
            decodeURIComponent(adminUser.password),
            database,
        ),
    });
    await owner.connect();

    process.env["DATABASE_URL"] = urlFor(probe, probePassword, database);
    pkg = await import("../src/index.ts");
    for (const migration of pkg.migrations) {
        await owner.query(migration.sql);
    }
    // The probe logs in the way the app does: a role of its own that holds wishbox_family.
    await owner.query(`grant wishbox_family to ${probe}`);

    reader = new pg.Client({ connectionString: urlFor(probe, probePassword, database) });
    await reader.connect();
}, 60_000);

afterAll(async () => {
    try {
        await reader.end();
        await owner.end();
    } finally {
        await dropDatabase(admin, database);
        await dropRole(admin, probe);
        await admin.end();
    }
}, 60_000);

describe("expand and contract migrations", () => {
    it("lists the migrations once each, in order", () => {
        const ids = pkg.migrations.map((m) => m.id);
        expect(ids.length).toBeGreaterThan(0);
        expect(new Set(ids).size).toBe(ids.length);
        expect([...ids].sort()).toEqual(ids);
    });

    it("never renames or retypes in place", () => {
        for (const migration of pkg.migrations) {
            const sql = migration.sql.replace(/--[^\n]*/g, "");
            expect(sql, migration.id).not.toMatch(/\brename\b/i);
            expect(sql, migration.id).not.toMatch(
                /\balter\s+column\s+\S+\s+(set\s+data\s+)?type\b/i,
            );
        }
    });

    it("creates every table eng 9.1 and live-play.md 3.2 name", async () => {
        const result = await owner.query<{ relname: string }>(
            `select relname from pg_class
              where relnamespace = 'public'::regnamespace and relkind in ('r', 'p')`,
        );
        const tables = result.rows.map((r) => r.relname);
        for (const table of [
            "families",
            ...familyTables,
            ...linkTables,
            "reviews",
            "look_reviews",
            "jobs",
        ]) {
            expect(tables, table).toContain(table);
        }
    });
});

describe("introspection (live-play.md 3.2)", () => {
    async function rlsTables(): Promise<Map<string, boolean>> {
        const result = await owner.query<{ relname: string; relrowsecurity: boolean }>(
            `select relname, relrowsecurity from pg_class
              where relnamespace = 'public'::regnamespace and relkind in ('r', 'p')`,
        );
        return new Map(result.rows.map((r) => [r.relname, r.relrowsecurity]));
    }

    async function policies(): Promise<Policy[]> {
        const result = await owner.query<{
            tablename: string;
            policyname: string;
            permissive: string;
            cmd: string;
            qual: string | null;
            with_check: string | null;
        }>(
            `select tablename, policyname, permissive, cmd, qual, with_check
               from pg_policies where schemaname = 'public'`,
        );
        return result.rows.map((p) => ({
            table: p.tablename,
            name: p.policyname,
            permissive: p.permissive,
            cmd: p.cmd,
            qual: p.qual,
            check: p.with_check,
        }));
    }

    async function tablesWithColumn(test: (name: string) => boolean): Promise<Set<string>> {
        const result = await owner.query<{ table_name: string; column_name: string }>(
            `select c.table_name, c.column_name from information_schema.columns c
               join information_schema.tables t
                 on t.table_schema = c.table_schema and t.table_name = c.table_name
              where c.table_schema = 'public' and t.table_type = 'BASE TABLE'`,
        );
        return new Set(result.rows.filter((r) => test(r.column_name)).map((r) => r.table_name));
    }

    function isSingleFamily(policy: Policy): boolean {
        const check = policy.check ?? policy.qual;
        return (
            policy.cmd === "ALL" &&
            policy.permissive === "PERMISSIVE" &&
            policy.qual !== null &&
            singleFamily.test(policy.qual) &&
            !/\bselect\b/i.test(policy.qual) &&
            check !== null &&
            singleFamily.test(check) &&
            !/\bselect\b/i.test(check)
        );
    }

    it("every family table has the single-family policy and play_cards alone has a friend-read policy", async () => {
        const rls = await rlsTables();
        const all = await policies();
        const withFamilyId = await tablesWithColumn((c) => c === "family_id");
        const tables = new Set(
            [...familyTables, ...withFamilyId].filter((t) => !linkTables.includes(t)),
        );
        for (const table of tables) {
            expect(rls.get(table), `${table} has RLS enabled`).toBe(true);
            const own = all.filter((p) => p.table === table);
            const single = own.filter(isSingleFamily);
            expect(single, `${table} has one single-family policy`).toHaveLength(1);
            const extra = own.filter((p) => !isSingleFamily(p));
            if (table === "play_cards") {
                expect(extra, "play_cards has one friend-read policy").toHaveLength(1);
                const friendRead = extra[0];
                expect(friendRead?.cmd).toBe("SELECT");
                expect(friendRead?.qual ?? "").toMatch(/\bfriendships\b/);
                expect(friendRead?.qual ?? "").toMatch(appFamily);
            } else {
                expect(extra, `${table} has no policy beyond the single-family one`).toEqual([]);
            }
        }
    });

    it("every table holding another family's id is a named link table with the two-family policy", async () => {
        const rls = await rlsTables();
        const all = await policies();
        const crossFamily = await tablesWithColumn(
            (c) => c !== "family_id" && /(^family_|_family$)/.test(c),
        );
        for (const table of crossFamily) {
            expect(linkTables, `${table} is on the link list`).toContain(table);
        }
        for (const table of linkTables) {
            expect(rls.get(table), `${table} has RLS enabled`).toBe(true);
            const own = all.filter((p) => p.table === table);
            expect(own.length, `${table} has a policy`).toBeGreaterThan(0);
            for (const policy of own) {
                expect(policy.qual ?? policy.check ?? "", `${table}.${policy.name}`).toMatch(
                    appFamily,
                );
            }
        }
    });

    it("every family and link table forces row-level security on its owner too", async () => {
        const result = await owner.query<{ relname: string; relforcerowsecurity: boolean }>(
            `select relname, relforcerowsecurity from pg_class
              where relnamespace = 'public'::regnamespace and relkind in ('r', 'p')`,
        );
        const forced = new Map(result.rows.map((r) => [r.relname, r.relforcerowsecurity]));
        for (const table of ["families", ...familyTables, ...linkTables]) {
            expect(forced.get(table), `${table} has FORCE ROW LEVEL SECURITY`).toBe(true);
        }
    });

    it("wishbox_family is no superuser, can't bypass row-level security and owns nothing", async () => {
        const result = await owner.query<{ rolsuper: boolean; rolbypassrls: boolean }>(
            "select rolsuper, rolbypassrls from pg_roles where rolname = 'wishbox_family'",
        );
        expect(result.rows).toEqual([{ rolsuper: false, rolbypassrls: false }]);
        const owned = await owner.query<{ name: string }>(
            `select c.oid::regclass::text as name from pg_class c
               join pg_roles r on r.oid = c.relowner
              where r.rolname = 'wishbox_family'
             union all
             select p.oid::regprocedure::text from pg_proc p
               join pg_roles r on r.oid = p.proowner
              where r.rolname = 'wishbox_family'`,
        );
        expect(owned.rows).toEqual([]);
    });

    it("no SECURITY DEFINER function can be run by PUBLIC", async () => {
        const result = await owner.query<{ name: string }>(
            `select p.oid::regprocedure::text as name
               from pg_proc p
               cross join lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) acl
              where p.prosecdef
                and p.pronamespace not in ('pg_catalog'::regnamespace,
                                           'information_schema'::regnamespace)
                and acl.grantee = 0 and acl.privilege_type = 'EXECUTE'`,
        );
        expect(result.rows.map((r) => r.name)).toEqual([]);
    });

    it("link tables have no column outside their allowed list", async () => {
        for (const table of linkTables) {
            const columns = (await columnsOf(table)).map((c) => c.name);
            expect(columns.length, `${table} exists`).toBeGreaterThan(0);
            for (const column of columns) {
                expect(linkColumns[table], `${table}.${column}`).toContain(column);
            }
        }
    });
});

describe("with three families seeded", () => {
    beforeAll(seedAll, 60_000);

    describe("cross-family reads (eng 9.1, live-play.md 3.2)", () => {
        it("a family reads only its own rows from every family table", async () => {
            for (const family of ["a", "b", "c"] as const) {
                const rows = await asFamily(family, "select id from families");
                expect(
                    rows.map((r) => r["id"]),
                    `families as ${family}`,
                ).toEqual([families[family]]);
                for (const table of familyTables.filter((t) => t !== "play_cards")) {
                    const read = await asFamily(family, `select family_id from ${table}`);
                    const mine = seeded.get(table)?.get(family) ?? [];
                    expect(read.length, `${table} as ${family}`).toBe(mine.length);
                    for (const row of read) {
                        expect(row["family_id"], `${table} as ${family}`).toBe(families[family]);
                    }
                }
            }
        });

        it("play_cards returns a friend's card only under an active friendship", async () => {
            const card = (f: Family): unknown => only("play_cards", f)["child_id"];
            const read = async (f: Family): Promise<unknown[]> =>
                (await asFamily(f, "select child_id from play_cards")).map((r) => r["child_id"]);
            expect(new Set(await read("a"))).toEqual(new Set([card("a"), card("b")]));
            expect(new Set(await read("b"))).toEqual(new Set([card("a"), card("b"), card("c")]));
            expect(new Set(await read("c"))).toEqual(new Set([card("b"), card("c")]));
        });

        it("link tables return only rows naming the current family", async () => {
            for (const family of ["a", "b", "c"] as const) {
                const id = families[family];
                const friendships = await asFamily(
                    family,
                    "select family_a, family_b from friendships",
                );
                const expected = [...(seeded.get("friendships")?.values() ?? [])]
                    .flat()
                    .filter((r) => r["family_a"] === id || r["family_b"] === id);
                expect(friendships.length, `friendships as ${family}`).toBe(expected.length);
                for (const row of friendships) {
                    expect(
                        [row["family_a"], row["family_b"]],
                        `friendships as ${family}`,
                    ).toContain(id);
                }

                const reports = await asFamily(
                    family,
                    "select reporter_family from friend_reports",
                );
                const filed = seeded.get("friend_reports")?.get(family) ?? [];
                expect(reports.length, `friend_reports as ${family}`).toBe(filed.length);
                for (const row of reports) {
                    expect(row["reporter_family"], `friend_reports as ${family}`).toBe(id);
                }

                const seats = [...(seeded.get("session_seats")?.values() ?? [])].flat();
                const mySessions = new Set(
                    seats.filter((s) => s["family_id"] === id).map((s) => s["session_id"]),
                );
                const sessions = await asFamily(family, "select id from sessions");
                expect(new Set(sessions.map((r) => r["id"])), `sessions as ${family}`).toEqual(
                    mySessions,
                );
                const seatRows = await asFamily(
                    family,
                    "select session_id, seat from session_seats",
                );
                const expectedSeats = seats.filter((s) => mySessions.has(s["session_id"]));
                expect(seatRows.length, `session_seats as ${family}`).toBe(expectedSeats.length);
                for (const row of seatRows) {
                    expect(mySessions.has(row["session_id"]), `session_seats as ${family}`).toBe(
                        true,
                    );
                }
            }
        });

        // live-play.md 3.2: every seat row of a family's sessions, with family_id hidden on seats
        // that aren't its own.
        it("session_seats hides family_id on seats that aren't the current family's", async () => {
            const seats = [...(seeded.get("session_seats")?.values() ?? [])].flat();
            for (const family of ["a", "b", "c"] as const) {
                const id = families[family];
                const rows = await asFamily(family, "select * from session_seats");
                const theirs = rows.filter((row) =>
                    seats.some(
                        (s) =>
                            s["session_id"] === row["session_id"] &&
                            String(s["seat"]) === String(row["seat"]) &&
                            s["family_id"] !== id,
                    ),
                );
                expect(theirs.length, `other families' seats as ${family}`).toBeGreaterThan(0);
                for (const row of theirs) {
                    expect(row["family_id"] ?? null, `session_seats as ${family}`).toBeNull();
                }
                const own = rows.filter((row) => !theirs.includes(row));
                expect(own.length, `own seats as ${family}`).toBeGreaterThan(0);
                for (const row of own) {
                    expect(row["family_id"], `session_seats as ${family}`).toBe(id);
                }
            }
        });

        it("the subject of a report can't read it", async () => {
            const reports = await asFamily("b", "select subject_family from friend_reports");
            for (const row of reports) {
                expect(row["subject_family"]).not.toBe(families.b);
            }
            expect(await asFamily("c", "select id from friend_reports")).toEqual([]);
        });

        it("a family can't write a row into another family or touch another family's rows", async () => {
            const touched = await asFamily(
                "a",
                "update games set family_id = family_id where family_id = $1 returning id",
                [families.b],
            );
            expect(touched).toEqual([]);
            await expect(
                asFamily("a", "update games set family_id = $1 where family_id = $2", [
                    families.b,
                    families.a,
                ]),
            ).rejects.toMatchObject({ code: "42501" });
        });

        it("reads nothing from a family table when no family is set", async () => {
            await reader.query("begin");
            const outcome: unknown = await reader.query<Row>("select id from games").then(
                (result) => result.rows,
                (error: unknown) => error,
            );
            await reader.query("rollback");
            expect(
                outcome instanceof Error || (Array.isArray(outcome) && outcome.length === 0),
            ).toBe(true);
        });
    });

    describe("attempts to cross families as wishbox_family (live-play.md 3.1 to 3.3)", () => {
        it("seated_sessions answers for the current family whatever family id it is given", async () => {
            const ab = sessionOf("a", "b");
            for (const other of ["b", "c"] as const) {
                const outcome = await inFamily("a", (query) =>
                    query("select seated_sessions($1::uuid) as id", [families[other]]),
                );
                if (outcome.ok) {
                    for (const row of outcome.rows) {
                        expect(row["id"], `seated_sessions(${other}) as a`).toBe(ab);
                    }
                }
            }
        });

        it("a family can't seat itself in a session it has no part in", async () => {
            const ab = sessionOf("a", "b");
            const bc = sessionOf("b", "c");
            for (const target of ["session_seats", "public.session_seats"]) {
                const seen = await inFamily("a", async (query) => {
                    // No returning clause: its read check would refuse the row on its own.
                    expectRefused(
                        await query(
                            `insert into ${target} (session_id, seat, family_id, child_id)
                             values ($1, 5, $2, $3)`,
                            [bc, families.a, only("children", "a")["id"]],
                        ),
                        `insert into ${target} as a`,
                    );
                    return query("select id from sessions");
                });
                expect(seen, `sessions as a after inserting into ${target}`).toEqual({
                    ok: true,
                    rows: [{ id: ab }],
                });
            }
        });

        it("a family can't change or remove another family's seat in a shared session", async () => {
            const ab = sessionOf("a", "b");
            for (const target of ["session_seats", "public.session_seats"]) {
                await inFamily("a", async (query) => {
                    expectRefused(
                        await query(
                            `update ${target} set result = '{"won": true}'
                              where session_id = $1 and seat = 1 returning seat`,
                            [ab],
                        ),
                        `update b's seat through ${target} as a`,
                    );
                    expectRefused(
                        await query(
                            `update ${target} set seat = 9
                              where session_id = $1 and seat = 1 returning seat`,
                            [ab],
                        ),
                        `move b's seat through ${target} as a`,
                    );
                    expectRefused(
                        await query(
                            `delete from ${target} where session_id = $1 and seat = 1 returning seat`,
                            [ab],
                        ),
                        `delete b's seat through ${target} as a`,
                    );
                });
            }
        });

        it("a family can still write its own seat", async () => {
            const ab = sessionOf("a", "b");
            const outcome = await inFamily("a", (query) =>
                query(
                    `update session_seats set result = '{"won": true}'
                      where session_id = $1 and seat = 0 returning seat`,
                    [ab],
                ),
            );
            expect(outcome).toEqual({ ok: true, rows: [{ seat: 0 }] });
        });

        // live-play.md 3.2 and 4.2: every pair of seats in a room is one family or an active
        // friendship, so c, a friend of b but not of a, can't join the session a hosts with b and
        // read a's child and game through it.
        it("a friend of a friend can't seat itself in a session", async () => {
            const ab = sessionOf("a", "b");
            const bc = sessionOf("b", "c");
            const viaB = only("friendships", "b")["id"];
            // No returning clause: its read check would refuse the row on its own.
            const seat = (target: string, session: unknown, n: number): [string, unknown[]] => [
                `insert into ${target} (session_id, seat, child_id, friendship_id)
                 values ($1, $2, $3, $4)`,
                [session, n, only("children", "c")["id"], viaB],
            ];
            const direct = await inFamily("c", async (query) => {
                await query(...seat("session_seats", bc, 8));
                return query("select seat from session_seats where session_id = $1 and seat = 8", [
                    bc,
                ]);
            });
            expect(direct, "c joining the session b hosts").toEqual({
                ok: true,
                rows: [{ seat: 8 }],
            });
            for (const target of ["session_seats", "public.session_seats"]) {
                const seen = await inFamily("c", async (query) => {
                    expectRefused(
                        await query(...seat(target, ab, 7)),
                        `insert into ${target} as c`,
                    );
                    return [
                        await query("select id from sessions"),
                        await query("select child_id from session_seats where session_id = $1", [
                            ab,
                        ]),
                    ];
                });
                expect(seen, `what c reads after inserting into ${target}`).toEqual([
                    { ok: true, rows: [{ id: bc }] },
                    { ok: true, rows: [] },
                ]);
            }
        });

        // A family's rows name only its own children: each child column with the family column
        // beside it refers to the pair, so naming another family's child fails its foreign key.
        it("a family can't write a row naming another family's child", async () => {
            const child = (f: Family): unknown => only("children", f)["id"];
            const game = only("games", "a")["id"];
            const writes: [string, (x: unknown) => [string, unknown[]]][] = [
                [
                    "games.child_id",
                    (x) => [
                        "insert into games (family_id, child_id) values ($1, $2)",
                        [families.a, x],
                    ],
                ],
                [
                    "turns.child_id",
                    (x) => [
                        `insert into turns (family_id, child_id, game_id, request_id)
                         values ($1, $2, $3, $4)`,
                        [families.a, x, game, randomUUID()],
                    ],
                ],
                [
                    "blocks.child_id",
                    (x) => [
                        `insert into blocks (family_id, child_id, blocked_child_id)
                         values ($1, $2, $3)`,
                        [families.a, x, child("d")],
                    ],
                ],
                [
                    "friend_invites.child_id",
                    (x) => [
                        `insert into friend_invites (family_id, child_id, code_hash)
                         values ($1, $2, $3)`,
                        [families.a, x, randomUUID()],
                    ],
                ],
                [
                    "friend_reports.reporter_child",
                    (x) => [
                        `insert into friend_reports
                           (reporter_family, reporter_child, subject_family, subject_child, reason)
                         values ($1, $2, $3, $4, 'unkind')`,
                        [families.a, x, families.c, child("c")],
                    ],
                ],
            ];
            await inFamily("a", async (query) => {
                for (const [what, write] of writes) {
                    const [mine, mineParams] = write(child("a"));
                    expect(await query(mine, mineParams), `${what} naming a's child`).toEqual({
                        ok: true,
                        rows: [],
                    });
                    const [theirs, theirsParams] = write(child("b"));
                    expect(await query(theirs, theirsParams), `${what} naming b's child`).toEqual({
                        ok: false,
                        code: "23503",
                    });
                }
                const report = `insert into friend_reports
                                  (reporter_family, reporter_child, subject_family, subject_child, reason)
                                values ($1, $2, $3, $4, 'unkind')`;
                expect(
                    await query(report, [families.a, child("a"), families.b, child("c")]),
                    "friend_reports.subject_child naming c's child as b's",
                ).toEqual({ ok: false, code: "23503" });
            });
        });

        // live-play.md 3.2: one row per pair of children, a < b by id.
        it("a friendship names its pair once, the lower child id first", async () => {
            const child = (f: Family): string => String(only("children", f)["id"]);
            const insert = async (x: Family, y: Family): Promise<Outcome> => {
                await owner.query("begin");
                try {
                    await owner.query(
                        `insert into friendships (child_a, family_a, child_b, family_b)
                         values ($1, $2, $3, $4)`,
                        [child(x), families[x], child(y), families[y]],
                    );
                    return { ok: true, rows: [] };
                } catch (error) {
                    const code: unknown =
                        error instanceof Error && "code" in error ? error.code : "";
                    return { ok: false, code: String(code) };
                } finally {
                    await owner.query("rollback");
                }
            };
            const [low, high] =
                child("a") < child("d") ? (["a", "d"] as const) : (["d", "a"] as const);
            expect(await insert(low, high), "a new pair, lower id first").toEqual({
                ok: true,
                rows: [],
            });
            expect(await insert(high, low), "a new pair, higher id first").toEqual({
                ok: false,
                code: "23514",
            });
            expect(await insert("a", "a"), "a child with itself").toEqual({
                ok: false,
                code: "23514",
            });
            const [first, second] =
                child("a") < child("b") ? (["a", "b"] as const) : (["b", "a"] as const);
            const reversed = await insert(second, first);
            expect(reversed.ok, "an open pair again, reversed").toBe(false);
        });

        it("a schema-qualified read of session_seats never shows another family's id", async () => {
            for (const family of ["a", "b", "c"] as const) {
                for (const text of [
                    "select family_id from public.session_seats",
                    "select * from public.session_seats",
                    "table public.session_seats",
                ]) {
                    const outcome = await inFamily(family, (query) => query(text));
                    if (outcome.ok) {
                        for (const row of outcome.rows) {
                            expect([families[family], null], `${text} as ${family}`).toContain(
                                row["family_id"] ?? null,
                            );
                        }
                    }
                }
            }
        });

        // live-play.md 3.3: both approvals are explicit, so neither family is connected by the
        // other family's action alone.
        describe("friendships need both grown-ups", () => {
            type Query = (text: string, params?: unknown[]) => Promise<Outcome>;

            function pair(x: Family, y: Family): Row {
                const [first, second] =
                    String(only("children", x)["id"]) < String(only("children", y)["id"])
                        ? [x, y]
                        : [y, x];
                return {
                    child_a: only("children", first)["id"],
                    family_a: families[first],
                    child_b: only("children", second)["id"],
                    family_b: families[second],
                };
            }

            function sideOf(row: Row, family: Family): "a" | "b" {
                return row["family_a"] === families[family] ? "a" : "b";
            }

            // What a friendship unlocks for the current family: an active row naming the friend,
            // and through it the friend's play card.
            async function linked(query: Query, friend: Family): Promise<Outcome[]> {
                const child = only("children", friend)["id"];
                return [
                    await query(
                        `select id from friendships
                          where state = 'active' and (child_a = $1 or child_b = $1)`,
                        [child],
                    ),
                    await query("select child_id from play_cards where child_id = $1", [child]),
                ];
            }

            const nothing: Outcome[] = [
                { ok: true, rows: [] },
                { ok: true, rows: [] },
            ];

            it("one family can't insert an active friendship naming another", async () => {
                const ids = pair("a", "d");
                const after = await inFamily("a", async (query) => {
                    await query(
                        `insert into friendships
                           (child_a, family_a, child_b, family_b, state,
                            approved_a_by, approved_a_at, approved_b_by, approved_b_at)
                         values ($1, $2, $3, $4, 'active', $5, now(), $6, now())`,
                        [
                            ids["child_a"],
                            ids["family_a"],
                            ids["child_b"],
                            ids["family_b"],
                            randomUUID(),
                            randomUUID(),
                        ],
                    );
                    return linked(query, "d");
                });
                expect(after).toEqual(nothing);
            });

            it("one family can't make its own pending friendship active", async () => {
                const ids = pair("a", "d");
                const mine = sideOf(ids, "a");
                const theirs = mine === "a" ? "b" : "a";
                const after = await inFamily("a", async (query) => {
                    const created = await query(
                        `insert into friendships
                           (child_a, family_a, child_b, family_b, state,
                            approved_${mine}_by, approved_${mine}_at)
                         values ($1, $2, $3, $4, 'pending', $5, now()) returning id`,
                        [
                            ids["child_a"],
                            ids["family_a"],
                            ids["child_b"],
                            ids["family_b"],
                            randomUUID(),
                        ],
                    );
                    const id = created.ok ? created.rows[0]?.["id"] : undefined;
                    await query("update friendships set state = 'active' where id = $1", [id]);
                    await query(
                        `update friendships
                            set approved_${theirs}_by = $2, approved_${theirs}_at = now(),
                                state = 'active'
                          where id = $1`,
                        [id, randomUUID()],
                    );
                    return linked(query, "d");
                });
                expect(after).toEqual(nothing);
            });

            it("the other grown-up's approval is what makes it active", async () => {
                const ids = pair("a", "d");
                const side = { a: sideOf(ids, "a"), d: sideOf(ids, "d") };
                const pending = await owner.query<{ id: string }>(
                    `insert into friendships
                       (child_a, family_a, child_b, family_b, state,
                        approved_${side.d}_by, approved_${side.d}_at)
                     values ($1, $2, $3, $4, 'pending', $5, now()) returning id`,
                    [
                        ids["child_a"],
                        ids["family_a"],
                        ids["child_b"],
                        ids["family_b"],
                        randomUUID(),
                    ],
                );
                const id = pending.rows[0]?.id;
                try {
                    const alone = await inFamily("d", async (query) => {
                        await query("update friendships set state = 'active' where id = $1", [id]);
                        return linked(query, "a");
                    });
                    expect(alone, "d with only its own approval").toEqual(nothing);

                    const approved = await inFamily("a", async (query) => {
                        const update = await query(
                            `update friendships
                                set approved_${side.a}_by = $2, approved_${side.a}_at = now(),
                                    state = 'active'
                              where id = $1 returning id`,
                            [id, randomUUID()],
                        );
                        expect(update, "a approving its own side").toEqual({
                            ok: true,
                            rows: [{ id }],
                        });
                        return linked(query, "d");
                    });
                    expect(approved).toEqual([
                        { ok: true, rows: [{ id }] },
                        { ok: true, rows: [{ child_id: only("children", "d")["id"] }] },
                    ]);
                } finally {
                    await owner.query("delete from friendships where id = $1", [id]);
                }
            });
        });
    });

    describe("withFamily", () => {
        it("runs the callback in a transaction with app.family set to the family", async () => {
            const result = await pkg.withFamily(families.b, (tx) =>
                tx.execute("select current_setting('app.family') as family, family_id from games"),
            );
            expect(result.rows.length).toBe(1);
            for (const row of result.rows) {
                expect(row["family"]).toBe(families.b);
                expect(row["family_id"]).toBe(families.b);
            }
        });

        it("rolls back when the callback throws", async () => {
            const before = await owner.query("select 1 from blocks where family_id = $1", [
                families.a,
            ]);
            await expect(
                pkg.withFamily(families.a, async (tx) => {
                    await tx.execute("delete from blocks");
                    throw new Error("stop");
                }),
            ).rejects.toThrow("stop");
            const after = await owner.query("select 1 from blocks where family_id = $1", [
                families.a,
            ]);
            expect(after.rowCount).toBe(before.rowCount);
            expect(after.rowCount).toBe(1);
        });

        it("commits what the callback writes", async () => {
            const written = await pkg.withFamily(families.a, (tx) =>
                tx.execute("insert into deletion_requests (family_id) values ($1) returning id", [
                    families.a,
                ]),
            );
            const id = written.rows[0]?.["id"];
            expect(id).toBeDefined();
            const stored = await owner.query(
                "select family_id from deletion_requests where id = $1",
                [id],
            );
            await owner.query("delete from deletion_requests where id = $1", [id]);
            expect(stored.rows).toEqual([{ family_id: families.a }]);
        });

        // build-plan.md 6.2: the harness drops the Postgres connection mid-session.
        it("keeps serving after Postgres drops its connections", async () => {
            const own = await reader.query<{ pid: number }>("select pg_backend_pid() as pid");
            await admin.query(
                `select pg_terminate_backend(pid) from pg_stat_activity
                  where usename = $1 and pid <> $2`,
                [probe, own.rows[0]?.pid],
            );
            await new Promise((resolve) => setTimeout(resolve, 200));
            const result = await pkg.withFamily(families.c, (tx) =>
                tx.execute("select family_id from games"),
            );
            expect(result.rows.map((row) => row["family_id"])).toEqual([families.c]);
        });
    });
});
