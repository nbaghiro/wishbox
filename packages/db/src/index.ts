// Data access: the migrations in order, and the job queue's states.

export interface Migration {
    readonly id: string;
    readonly sql: string;
}

export const migrations: readonly Migration[] = [];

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
