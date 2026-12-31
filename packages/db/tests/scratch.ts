// The databases and roles the tests make on the shared Postgres. Each name carries the id of the
// process that made it, so a run that was killed before its afterAll (a timeout, a Stryker worker
// that was stopped) leaves names the next run can tell are abandoned and drop.

import { randomUUID } from "node:crypto";
import type pg from "pg";

const prefix = "wbx_dat1_";
const owned = /^wbx_dat1_p(\d+)_/;

export function scratchName(kind: string): string {
    const tag = randomUUID().replaceAll("-", "").slice(0, 12);
    return `${prefix}p${String(process.pid)}_${kind}_${tag}`;
}

function alive(pid: number): boolean {
    try {
        process.kill(pid, 0);
        return true;
    } catch (error) {
        return error instanceof Error && "code" in error && error.code === "EPERM";
    }
}

function abandoned(name: string): boolean {
    const pid = owned.exec(name)?.[1];
    return pid !== undefined && !alive(Number(pid));
}

// Another process may be dropping the same name at once, so a failed drop counts only if the
// object is still there afterwards.
async function drop(
    admin: pg.Client,
    statement: string,
    stillThere: string,
    name: string,
): Promise<void> {
    try {
        await admin.query(statement);
    } catch (error) {
        const left = await admin.query(stillThere, [name]);
        if (left.rowCount !== 0) {
            throw error;
        }
    }
}

export async function sweep(admin: pg.Client): Promise<void> {
    const databases = await admin.query<{ name: string }>(
        "select datname as name from pg_database where starts_with(datname, $1)",
        [prefix],
    );
    for (const { name } of databases.rows.filter((r) => abandoned(r.name))) {
        await dropDatabase(admin, name);
    }
    const roles = await admin.query<{ name: string }>(
        "select rolname as name from pg_roles where starts_with(rolname, $1)",
        [prefix],
    );
    for (const { name } of roles.rows.filter((r) => abandoned(r.name))) {
        await dropRole(admin, name);
    }
}

export async function dropDatabase(admin: pg.Client, name: string): Promise<void> {
    await drop(
        admin,
        `drop database if exists "${name}" with (force)`,
        "select 1 from pg_database where datname = $1",
        name,
    );
}

export async function dropRole(admin: pg.Client, name: string): Promise<void> {
    await drop(
        admin,
        `drop role if exists "${name}"`,
        "select 1 from pg_roles where rolname = $1",
        name,
    );
}
