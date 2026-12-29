// Data access: the migrations in order, withFamily, and the job queue's states.

import { schemaMigrations } from "./migrations.ts";

export { withFamily, type FamilyTx, type QueryResult, type Row } from "./family.ts";

export interface Migration {
    readonly id: string;
    readonly sql: string;
}

export const migrations: readonly Migration[] = schemaMigrations;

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
