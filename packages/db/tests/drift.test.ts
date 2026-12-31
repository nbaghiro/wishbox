// DAT-1: the package refuses to load when schema.ts and the migrations drizzle-kit generated from
// it disagree. Each case copies the package's sources and migrations, edits the newest snapshot
// the way a schema change without its migration would leave it, and loads the copy. The static
// import is the module the package loads, which an unedited copy must match.

import { cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { schemaMigrations } from "../src/migrations.ts";

type Json = Record<string, unknown>;

const root = join(import.meta.dirname, "..");
const copies: string[] = [];

function isRecord(value: unknown): value is Json {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

function record(value: unknown, where: string): Json {
    if (!isRecord(value)) {
        throw new Error(`${where} isn't an object`);
    }
    return value;
}

function records(value: unknown, where: string): Json[] {
    if (!Array.isArray(value)) {
        throw new Error(`${where} isn't a list`);
    }
    return value.map((item: unknown) => record(item, where));
}

function at(value: unknown, ...path: string[]): Json {
    let current = record(value, "snapshot");
    for (const key of path) {
        current = record(current[key], path.join("."));
    }
    return current;
}

function newestSnapshot(journal: Json): string {
    const entries = journal["entries"];
    if (!Array.isArray(entries)) {
        throw new Error("the journal has no entries");
    }
    return `${String(entries.length - 1).padStart(4, "0")}_snapshot.json`;
}

// Copies src and migrations, applies the edits, and imports the copy's migrations module. A
// replacement is written as the whole file instead.
async function load(edit: {
    snapshot?: (s: Json) => void;
    journal?: (j: Json) => void;
    replace?: { snapshot?: unknown; journal?: unknown };
}): Promise<Json> {
    const copy = mkdtempSync(join(tmpdir(), "wbx-db-drift-"));
    copies.push(copy);
    cpSync(join(root, "src"), join(copy, "src"), { recursive: true });
    cpSync(join(root, "migrations"), join(copy, "migrations"), { recursive: true });
    symlinkSync(join(root, "node_modules"), join(copy, "node_modules"), "dir");
    const meta = join(copy, "migrations", "meta");
    const journal = record(
        JSON.parse(readFileSync(join(meta, "_journal.json"), "utf8")),
        "journal",
    );
    const snapshotPath = join(meta, newestSnapshot(journal));
    const snapshot = record(JSON.parse(readFileSync(snapshotPath, "utf8")), "snapshot");
    edit.snapshot?.(snapshot);
    edit.journal?.(journal);
    const replace = edit.replace ?? {};
    writeFileSync(
        snapshotPath,
        JSON.stringify("snapshot" in replace ? replace.snapshot : snapshot),
    );
    writeFileSync(
        join(meta, "_journal.json"),
        JSON.stringify("journal" in replace ? replace.journal : journal),
    );
    const module: unknown = await import(pathToFileURL(join(copy, "src", "migrations.ts")).href);
    return record(module, "module");
}

afterAll(() => {
    for (const copy of copies) {
        rmSync(copy, { recursive: true, force: true });
    }
});

const table = (s: Json, name: string): Json => at(s, "tables", `public.${name}`);

const drifts: Record<string, (s: Json) => void> = {
    "a column's nullability": (s) => {
        at(table(s, "friendships"), "columns", "child_a")["notNull"] = false;
    },
    "a missing column": (s) => {
        delete at(table(s, "friendships"), "columns")["ended_at"];
    },
    "an extra column": (s) => {
        at(table(s, "jobs"), "columns")["extra"] = {
            name: "extra",
            type: "text",
            primaryKey: false,
            notNull: false,
        };
    },
    "a column's type": (s) => {
        at(table(s, "jobs"), "columns", "attempts")["type"] = "bigint";
    },
    "a column's default": (s) => {
        at(table(s, "friendships"), "columns", "state")["default"] = "'active'";
    },
    "a dropped default": (s) => {
        delete at(table(s, "jobs"), "columns", "state")["default"];
    },
    "an enum's values": (s) => {
        at(s, "enums", "public.friendship_state")["values"] = ["pending", "active", "closed"];
    },
    "an enum's value order": (s) => {
        at(s, "enums", "public.friendship_state")["values"] = ["active", "pending", "ended"];
    },
    "a missing enum": (s) => {
        delete at(s, "enums")["public.report_reason"];
    },
    "a foreign key's delete action": (s) => {
        at(table(s, "friendships"), "foreignKeys", "friendships_child_a_children_id_fk")[
            "onDelete"
        ] = "no action";
    },
    "a foreign key's update action": (s) => {
        at(table(s, "friendships"), "foreignKeys", "friendships_child_a_children_id_fk")[
            "onUpdate"
        ] = "cascade";
    },
    "a missing foreign key": (s) => {
        delete at(table(s, "friendships"), "foreignKeys")["friendships_child_a_children_id_fk"];
    },
    "a policy's using clause": (s) => {
        const policy = at(table(s, "play_cards"), "policies", "play_cards_friend_read");
        policy["using"] = String(policy["using"]).replace("'active'", "'pending'");
    },
    "a policy's with check clause": (s) => {
        at(table(s, "play_cards"), "policies", "play_cards_family")["withCheck"] = "true";
    },
    "a policy's command": (s) => {
        at(table(s, "play_cards"), "policies", "play_cards_friend_read")["for"] = "ALL";
    },
    "a missing policy": (s) => {
        delete at(table(s, "play_cards"), "policies")["play_cards_friend_read"];
    },
    "a missing index": (s) => {
        delete at(table(s, "friendships"), "indexes")["friendships_pair"];
    },
    "a missing check": (s) => {
        delete at(table(s, "jobs"), "checkConstraints")["jobs_state_check"];
    },
    "a missing unique constraint": (s) => {
        delete at(table(s, "jobs"), "uniqueConstraints")["jobs_kind_key_key"];
    },
    "a missing composite primary key": (s) => {
        delete at(table(s, "session_seats"), "compositePrimaryKeys")[
            "session_seats_session_id_seat_pk"
        ];
    },
    "a missing table": (s) => {
        delete at(s, "tables")["public.jobs"];
    },
    "an extra table": (s) => {
        const tables = at(s, "tables");
        tables["public.extra"] = { ...table(s, "jobs"), name: "extra" };
    },
};

describe("drift between schema.ts and the migrations", () => {
    it("loads an unedited copy with every migration in the journal", async () => {
        const module = await load({});
        const journal = record(
            JSON.parse(readFileSync(join(root, "migrations", "meta", "_journal.json"), "utf8")),
            "journal",
        );
        const tags = records(journal["entries"], "entries").map((e) => e["tag"]);
        const loaded = records(module["schemaMigrations"], "schemaMigrations");
        expect(loaded).toEqual(schemaMigrations);
        expect(loaded.map((m) => m["id"])).toEqual(tags);
        for (const migration of loaded) {
            expect(migration["sql"]).toBe(
                readFileSync(join(root, "migrations", `${String(migration["id"])}.sql`), "utf8"),
            );
        }
    });

    for (const [what, edit] of Object.entries(drifts)) {
        it(`refuses to load on ${what}`, async () => {
            await expect(load({ snapshot: edit })).rejects.toThrow(/pnpm migrations:generate/);
        });
    }

    it("names every section that drifted", async () => {
        await expect(
            load({
                snapshot: (s) => {
                    delete at(s, "tables")["public.jobs"];
                    delete at(s, "enums")["public.report_reason"];
                },
            }),
        ).rejects.toThrow(
            "run pnpm migrations:generate: schema.ts and the migrations differ in tables, enums",
        );
    });

    it("refuses to load on a section the snapshot lacks", async () => {
        await expect(
            load({
                snapshot: (s) => {
                    delete s["policies"];
                },
            }),
        ).rejects.toThrow(/differ in policies$/);
    });

    it("refuses to load on a section only the snapshot has", async () => {
        await expect(
            load({
                snapshot: (s) => {
                    s["extra"] = {};
                },
            }),
        ).rejects.toThrow(/differ in extra$/);
    });

    for (const [what, value] of [
        ["null", null],
        ["a list", []],
        ["a string", "snapshot"],
    ] as const) {
        it(`refuses to load a snapshot that is ${what}`, async () => {
            await expect(load({ replace: { snapshot: value } })).rejects.toThrow(
                /migrations\/meta\/\d{4}_snapshot\.json isn't a JSON object/,
            );
        });

        it(`refuses to load a journal that is ${what}`, async () => {
            await expect(load({ replace: { journal: value } })).rejects.toThrow(
                "migrations/meta/_journal.json isn't a JSON object",
            );
        });
    }

    it("refuses to load a journal with no entries", async () => {
        await expect(
            load({
                journal: (j) => {
                    j["entries"] = {};
                },
            }),
        ).rejects.toThrow(/_journal\.json has no entries/);
    });

    it("refuses to load a journal entry without a tag", async () => {
        await expect(
            load({
                journal: (j) => {
                    const entries = records(j["entries"], "entries");
                    j["entries"] = [...entries, { idx: entries.length }];
                },
            }),
        ).rejects.toThrow(/no tag/);
    });

    for (const [what, entry] of [
        ["that is null", null],
        ["whose tag isn't a string", { idx: 4, tag: 4 }],
    ] as const) {
        it(`refuses to load a journal entry ${what}`, async () => {
            await expect(
                load({
                    journal: (j) => {
                        j["entries"] = [...records(j["entries"], "entries"), entry];
                    },
                }),
            ).rejects.toThrow("a journal entry has no tag");
        });
    }
});
