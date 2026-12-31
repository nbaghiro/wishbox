// The tests' own scratch objects on the shared Postgres: a run killed before its afterAll leaves
// databases and roles behind, and the next run's setup drops them.

import { spawnSync } from "node:child_process";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { dropDatabase, dropRole, scratchName, sweep } from "./scratch.ts";

const adminUrl = process.env["DATABASE_URL"] ?? "postgres://wishbox:wishbox@127.0.0.1:8473/wishbox";

let admin: pg.Client;
const live = scratchName("live");

// A process that has exited, so its id names nothing that is running.
function exitedPid(): number {
    const child = spawnSync(process.execPath, ["-e", ""]);
    expect(child.status).toBe(0);
    return child.pid;
}

async function exists(kind: "database" | "role", name: string): Promise<boolean> {
    const result = await admin.query(
        kind === "database"
            ? "select 1 from pg_database where datname = $1"
            : "select 1 from pg_roles where rolname = $1",
        [name],
    );
    return result.rowCount === 1;
}

beforeAll(async () => {
    admin = new pg.Client({ connectionString: adminUrl });
    await admin.connect();
}, 60_000);

afterAll(async () => {
    try {
        await dropDatabase(admin, live);
        await dropRole(admin, live);
    } finally {
        await admin.end();
    }
}, 60_000);

describe("scratch databases and roles", () => {
    it("names each after the process that made it", () => {
        expect(scratchName("x")).toMatch(
            new RegExp(`^wbx_dat1_p${String(process.pid)}_x_[0-9a-f]{12}$`),
        );
        expect(scratchName("x")).not.toBe(scratchName("x"));
    });

    it("drops what an exited run left and keeps what a running one holds", async () => {
        const left = `wbx_dat1_p${String(exitedPid())}_left_${live.slice(-12)}`;
        for (const name of [left, live]) {
            await admin.query(`create database ${name}`);
            await admin.query(`create role ${name} nologin`);
        }
        await sweep(admin);
        expect(await exists("database", left), "the exited run's database").toBe(false);
        expect(await exists("role", left), "the exited run's role").toBe(false);
        expect(await exists("database", live), "this run's database").toBe(true);
        expect(await exists("role", live), "this run's role").toBe(true);
    }, 60_000);
});
