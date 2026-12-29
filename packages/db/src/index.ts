// Data access: the migrations in order, withFamily, and the job queue's states.

export interface Migration {
    readonly id: string;
    readonly sql: string;
}

export const migrations: readonly Migration[] = [];

export type Row = Record<string, unknown>;

export interface QueryResult {
    readonly rows: Row[];
    readonly rowCount: number;
}

export interface FamilyTx {
    execute(text: string, params?: readonly unknown[]): Promise<QueryResult>;
}

export function withFamily<T>(familyId: string, run: (tx: FamilyTx) => Promise<T>): Promise<T> {
    return Promise.reject(new Error(`withFamily(${familyId}, ${run.name}) is not built yet`));
}

export type JobState = "queued" | "claimed" | "done" | "failed";

export function nextJobState(state: JobState, ok: boolean): JobState {
    switch (state) {
        case "queued":
            return "claimed";
        case "claimed":
            return ok ? "done" : "failed";
        case "done":
        case "failed":
            return state;
    }
}
