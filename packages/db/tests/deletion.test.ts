// DAT-1, live-play.md 8.4 and eng 9.4: deleting a child or a family removes every row that names
// them, and the friends they played with keep their own seats and results. The deletion job runs
// as the server, which sets no app.family, so the deletes here run on the owner's connection.

import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { migrations } from "../src/index.ts";
import { dropDatabase, scratchName, sweep } from "./scratch.ts";

const adminUrl = process.env["DATABASE_URL"] ?? "postgres://wishbox:wishbox@127.0.0.1:8473/wishbox";

const database = scratchName("deletion");

let admin: pg.Client;
let owner: pg.Client;

interface Family {
    id: string;
    child: string;
    game: string;
    version: string;
}

const names = ["a", "b", "c"] as const;
type Name = (typeof names)[number];
const seededFamilies = new Map<Name, Family>();
const friendships = new Map<string, string>();
const sessions = new Map<Name, string>();

function family(name: Name): Family {
    const found = seededFamilies.get(name);
    if (found === undefined) {
        throw new Error(`no seeded family ${name}`);
    }
    return found;
}

function friendship(x: Name, y: Name): string {
    const found = friendships.get([x, y].sort().join(""));
    if (found === undefined) {
        throw new Error(`no seeded friendship ${x}${y}`);
    }
    return found;
}

function session(host: Name): string {
    const found = sessions.get(host);
    if (found === undefined) {
        throw new Error(`no seeded session hosted by ${host}`);
    }
    return found;
}

async function one(text: string, params: unknown[]): Promise<string> {
    const result = await owner.query<{ id: string }>(text, params);
    const id = result.rows[0]?.id;
    if (id === undefined) {
        throw new Error(`no row from ${text}`);
    }
    return id;
}

async function seedFamily(name: Name): Promise<void> {
    const id = randomUUID();
    await owner.query(
        `insert into families (id, region, plan, data_key_id) values ($1, 'ca', 'family', 'key-1')`,
        [id],
    );
    const child = await one("insert into children (family_id) values ($1) returning id", [id]);
    await owner.query("insert into play_cards (child_id, family_id) values ($1, $2)", [child, id]);
    await owner.query(
        "insert into friend_invites (family_id, child_id, code_hash) values ($1, $2, $3)",
        [id, child, randomUUID()],
    );
    const game = await one("insert into games (family_id, child_id) values ($1, $2) returning id", [
        id,
        child,
    ]);
    const version = await one(
        "insert into versions (family_id, game_id, n) values ($1, $2, 1) returning id",
        [id, game],
    );
    const turn = await one(
        `insert into turns (family_id, child_id, game_id, request_id, base_version, version_id)
         values ($1, $2, $3, $4, $5, $5) returning id`,
        [id, child, game, randomUUID(), version],
    );
    await owner.query("update versions set turn_id = $1 where id = $2", [turn, version]);
    await owner.query("update games set current_version = $1 where id = $2", [version, game]);
    await owner.query(
        "insert into turn_events (family_id, turn_id, seq, kind) values ($1, $2, 0, 'started')",
        [id, turn],
    );
    await owner.query(
        "insert into version_blobs (family_id, version_id, blob_key) values ($1, $2, 'blob')",
        [id, version],
    );
    await owner.query(
        `insert into version_traits (family_id, version_id, trait_source_hash)
         values ($1, $2, 'trait')`,
        [id, version],
    );
    await owner.query("insert into deletion_requests (family_id) values ($1)", [id]);
    seededFamilies.set(name, { id, child, game, version });
}

async function befriend(x: Name, y: Name): Promise<void> {
    const [first, second] = [family(x), family(y)].sort((p, q) => (p.child < q.child ? -1 : 1));
    if (first === undefined || second === undefined) {
        throw new Error("no pair to befriend");
    }
    const id = await one(
        `insert into friendships
           (child_a, family_a, child_b, family_b, state,
            approved_a_by, approved_a_at, approved_b_by, approved_b_at)
         values ($1, $2, $3, $4, 'active', $5, now(), $6, now()) returning id`,
        [first.child, first.id, second.child, second.id, randomUUID(), randomUUID()],
    );
    friendships.set([x, y].sort().join(""), id);
}

// A session on the host's game: the host in seat 0 and the guest, through their friendship, in
// seat 1, each with a result.
async function play(host: Name, guest: Name): Promise<void> {
    const id = await one("insert into sessions (game_version_id) values ($1) returning id", [
        family(host).version,
    ]);
    await owner.query(
        `insert into session_seats (session_id, seat, family_id, child_id, result)
         values ($1, 0, $2, $3, '{"won": false}')`,
        [id, family(host).id, family(host).child],
    );
    await owner.query(
        `insert into session_seats (session_id, seat, family_id, child_id, friendship_id, result)
         values ($1, 1, $2, $3, $4, '{"won": true}')`,
        [id, family(guest).id, family(guest).child, friendship(host, guest)],
    );
    sessions.set(host, id);
}

async function report(reporter: Name, subject: Name, where: Name): Promise<void> {
    await owner.query(
        `insert into friend_reports
           (reporter_family, reporter_child, subject_family, subject_child, session_id, reason)
         values ($1, $2, $3, $4, $5, 'unkind')`,
        [
            family(reporter).id,
            family(reporter).child,
            family(subject).id,
            family(subject).child,
            session(where),
        ],
    );
}

// Every uuid column of every table, read straight from the catalogue, so a table added later is
// checked too.
async function rowsNaming(ids: readonly string[]): Promise<string[]> {
    const columns = await owner.query<{ table_name: string; column_name: string }>(
        `select c.table_name, c.column_name from information_schema.columns c
           join information_schema.tables t
             on t.table_schema = c.table_schema and t.table_name = c.table_name
          where c.table_schema = 'public' and t.table_type = 'BASE TABLE' and c.udt_name = 'uuid'`,
    );
    const found: string[] = [];
    for (const { table_name: table, column_name: column } of columns.rows) {
        const result = await owner.query<{ value: string }>(
            `select "${column}"::text as value from "${table}" where "${column}" = any($1::uuid[])`,
            [ids],
        );
        for (const row of result.rows) {
            found.push(`${table}.${column} = ${row.value}`);
        }
    }
    return found;
}

async function seatsOf(
    name: Name,
): Promise<{ session_id: string; seat: number; result: unknown }[]> {
    const result = await owner.query<{ session_id: string; seat: number; result: unknown }>(
        `select session_id, seat, result from session_seats where family_id = $1
          order by session_id, seat`,
        [family(name).id],
    );
    return result.rows;
}

beforeAll(async () => {
    admin = new pg.Client({ connectionString: adminUrl });
    await admin.connect();
    await sweep(admin);
    await admin.query(`create database ${database}`);
    const url = new URL(adminUrl);
    url.pathname = `/${database}`;
    owner = new pg.Client({ connectionString: url.toString() });
    await owner.connect();
    for (const migration of migrations) {
        await owner.query(migration.sql);
    }

    // a and b are friends, and so are b and c; each hosts a session on its own game.
    for (const name of names) {
        await seedFamily(name);
    }
    await befriend("a", "b");
    await befriend("b", "c");
    await play("a", "b");
    await play("b", "c");
    await play("c", "b");
    await owner.query(
        `insert into shares (family_id, version_id, scope, friendship_id)
         values ($1, $2, 'friend', $3)`,
        [family("b").id, family("b").version, friendship("a", "b")],
    );
    await owner.query(
        `insert into shares (family_id, version_id, scope, friendship_id)
         values ($1, $2, 'friend', $3)`,
        [family("b").id, family("b").version, friendship("b", "c")],
    );
    await owner.query(
        "insert into blocks (family_id, child_id, blocked_child_id) values ($1, $2, $3)",
        [family("a").id, family("a").child, family("c").child],
    );
    await owner.query(
        "insert into blocks (family_id, child_id, blocked_child_id) values ($1, $2, $3)",
        [family("c").id, family("c").child, family("a").child],
    );
    await report("b", "a", "a");
    await report("a", "b", "a");
    await report("b", "c", "c");
    await report("b", "c", "b");
    await report("c", "b", "b");
}, 60_000);

afterAll(async () => {
    try {
        await owner.end();
    } finally {
        await dropDatabase(admin, database);
        await admin.end();
    }
}, 60_000);

describe("deletion (live-play.md 8.4, eng 9.4)", () => {
    it("deleting a child removes every row naming it and its friends keep their seats", async () => {
        const a = family("a");
        const ab = friendship("a", "b");
        const before = await seatsOf("b");
        expect(before.length).toBe(3);

        await owner.query("delete from children where id = $1", [a.child]);

        expect(await rowsNaming([a.child, a.game, a.version, ab])).toEqual([]);
        expect(await seatsOf("b"), "b's seats and results").toEqual(before);
        const kept = await owner.query("select 1 from sessions where id = $1", [session("a")]);
        expect(kept.rowCount, "the session b played in on a's game").toBe(1);
        const parent = await owner.query("select 1 from families where id = $1", [a.id]);
        expect(parent.rowCount, "a's family outlives its child").toBe(1);
    });

    it("deleting a family removes every row naming it and its friends keep their seats", async () => {
        const c = family("c");
        const bc = friendship("b", "c");
        const before = await seatsOf("b");
        expect(before.length).toBe(3);

        await owner.query("delete from families where id = $1", [c.id]);

        expect(await rowsNaming([c.id, c.child, c.game, c.version, bc])).toEqual([]);
        expect(await seatsOf("b"), "b's seats and results").toEqual(before);
        const kept = await owner.query("select id from sessions where id = any($1::uuid[])", [
            [session("b"), session("c")],
        ]);
        expect(kept.rowCount, "the sessions b played with c").toBe(2);
        const own = await owner.query("select 1 from versions where id = $1 and family_id = $2", [
            family("b").version,
            family("b").id,
        ]);
        expect(own.rowCount, "b's own game").toBe(1);
    });
});
