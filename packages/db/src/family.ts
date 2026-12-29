// Every query on family data runs through withFamily, which sets app.family for one transaction so
// the row-level security policies of the migrations apply.

import pg from "pg";

export type Row = Record<string, unknown>;

export interface QueryResult {
    readonly rows: Row[];
    readonly rowCount: number;
}

export interface FamilyTx {
    execute(text: string, params?: readonly unknown[]): Promise<QueryResult>;
}

let pool: pg.Pool | undefined;

function connections(): pg.Pool {
    if (pool === undefined) {
        const created = new pg.Pool({ connectionString: process.env["DATABASE_URL"] });
        // An idle connection Postgres closes emits an error here; the pool drops it and opens a
        // fresh one on the next checkout.
        created.on("error", () => undefined);
        pool = created;
    }
    return pool;
}

export async function withFamily<T>(
    familyId: string,
    run: (tx: FamilyTx) => Promise<T>,
): Promise<T> {
    const client = await connections().connect();
    let broken: Error | undefined;
    try {
        await client.query("begin");
        await client.query("select set_config('app.family', $1, true)", [familyId]);
        const tx: FamilyTx = {
            async execute(text, params = []) {
                const result = await client.query<Row>(text, [...params]);
                return { rows: result.rows, rowCount: result.rowCount ?? 0 };
            },
        };
        const value = await run(tx);
        await client.query("commit");
        return value;
    } catch (error) {
        await client.query("rollback").catch((rollbackError: unknown) => {
            broken = rollbackError instanceof Error ? rollbackError : new Error("rollback failed");
        });
        throw error;
    } finally {
        client.release(broken);
    }
}
