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
        // An idle connection Postgres closes emits an error here. The pool drops that connection
        // and opens a fresh one on the next checkout, so the error is reported, not thrown.
        created.on("error", (error) => {
            process.emitWarning(error);
        });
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
        const set = await client.query<{ enforced: boolean }>(
            `select set_config('app.family', $1, true),
                    row_security_active('public.families') as enforced`,
            [familyId],
        );
        // A superuser, a BYPASSRLS role or the tables' owner would skip the policies, so the
        // transaction drops to the role the migrations make for this.
        if (set.rows[0]?.enforced !== true) {
            await client.query("set local role wishbox_family");
        }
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
