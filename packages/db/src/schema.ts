// The schema of eng 9.1 and live-play.md 3.2. drizzle-kit generates the migrations in
// ../migrations from it; the role, the masked seat view and the functions the policies call are
// custom migrations there. A column or table changes by adding the new one, moving readers and
// writers over, then dropping the old one in a later migration (expand and contract).

import { sql } from "drizzle-orm";
import {
    bigint,
    check,
    customType,
    foreignKey,
    index,
    integer,
    jsonb,
    numeric,
    pgEnum,
    pgPolicy,
    pgTable,
    primaryKey,
    smallint,
    text,
    timestamp,
    unique,
    uniqueIndex,
    uuid,
    type AnyPgColumn,
} from "drizzle-orm/pg-core";

const bytea = customType<{ data: Uint8Array; driverData: Uint8Array }>({
    dataType: () => "bytea",
});

const currentFamily = sql`nullif(current_setting('app.family', true), '')::uuid`;

function stamp(name: string) {
    return timestamp(name, { withTimezone: true });
}

function created(name: string) {
    return stamp(name).notNull().defaultNow();
}

function familyId() {
    return uuid("family_id")
        .notNull()
        .references(() => families.id, { onDelete: "cascade" });
}

// A row's child belongs to the family the row names for it.
function ownChild(name: string, child: AnyPgColumn, family: AnyPgColumn) {
    return foreignKey({
        name,
        columns: [child, family],
        foreignColumns: [children.id, children.familyId],
    }).onDelete("cascade");
}

// The one policy of a family table: rows of the family app.family names, read and written.
function singleFamily(table: string) {
    return pgPolicy(`${table}_family`, {
        as: "permissive",
        for: "all",
        to: "public",
        using: sql`family_id = ${currentFamily}`,
        withCheck: sql`family_id = ${currentFamily}`,
    });
}

export const families = pgTable(
    "families",
    {
        id: uuid("id").primaryKey(),
        region: text("region").notNull(),
        plan: text("plan").notNull(),
        consentMethod: text("consent_method"),
        consentedAt: stamp("consented_at"),
        dataKeyId: text("data_key_id").notNull(),
    },
    () => [
        pgPolicy("families_own", {
            as: "permissive",
            for: "all",
            to: "public",
            using: sql`id = ${currentFamily}`,
            withCheck: sql`id = ${currentFamily}`,
        }),
    ],
);

export const children = pgTable(
    "children",
    {
        id: uuid("id").primaryKey().defaultRandom(),
        familyId: familyId(),
        displayNameEnc: bytea("display_name_enc"),
        band: text("band"),
        settings: jsonb("settings").notNull().default({}),
        dailyBudgetUsd: numeric("daily_budget_usd").notNull().default("0"),
    },
    (t) => [
        // The target of the foreign keys that tie a child to the family a row names for it.
        unique("children_id_family_id_key").on(t.id, t.familyId),
        index("children_family").on(t.familyId),
        singleFamily("children"),
    ],
);

export const games = pgTable(
    "games",
    {
        id: uuid("id").primaryKey().defaultRandom(),
        familyId: familyId(),
        childId: uuid("child_id")
            .notNull()
            .references(() => children.id, { onDelete: "cascade" }),
        titleEnc: bytea("title_enc"),
        currentVersion: uuid("current_version").references((): AnyPgColumn => versions.id),
        ptrSeq: bigint("ptr_seq", { mode: "number" }).notNull().default(0),
        shareState: text("share_state").notNull().default("private"),
        remixOf: uuid("remix_of"),
    },
    (t) => [
        ownChild("games_child_id_family_id_fk", t.childId, t.familyId),
        index("games_family").on(t.familyId),
        singleFamily("games"),
    ],
);

export const versions = pgTable(
    "versions",
    {
        id: uuid("id").primaryKey().defaultRandom(),
        familyId: familyId(),
        gameId: uuid("game_id")
            .notNull()
            .references(() => games.id, { onDelete: "cascade" }),
        n: integer("n").notNull(),
        parent: uuid("parent").references((): AnyPgColumn => versions.id),
        simHash: text("sim_hash"),
        lookHash: text("look_hash"),
        versionHash: text("version_hash"),
        ops: jsonb("ops").notNull().default([]),
        author: text("author"),
        surface: text("surface"),
        turnId: uuid("turn_id").references((): AnyPgColumn => turns.id),
        state: text("state").notNull().default("draft"),
        specVersion: integer("spec_version"),
        createdAt: created("created_at"),
    },
    (t) => [
        unique("versions_game_id_n_key").on(t.gameId, t.n),
        index("versions_game_created").on(t.gameId, t.createdAt),
        index("versions_sim_hash").on(t.simHash),
        singleFamily("versions"),
    ],
);

export const versionBlobs = pgTable(
    "version_blobs",
    {
        familyId: familyId(),
        versionId: uuid("version_id")
            .notNull()
            .references(() => versions.id, { onDelete: "cascade" }),
        blobKey: text("blob_key").notNull(),
    },
    (t) => [primaryKey({ columns: [t.versionId, t.blobKey] }), singleFamily("version_blobs")],
);

export const versionTraits = pgTable(
    "version_traits",
    {
        familyId: familyId(),
        versionId: uuid("version_id")
            .notNull()
            .references(() => versions.id, { onDelete: "cascade" }),
        traitSourceHash: text("trait_source_hash").notNull(),
    },
    (t) => [
        primaryKey({ columns: [t.versionId, t.traitSourceHash] }),
        index("version_traits_source").on(t.traitSourceHash),
        singleFamily("version_traits"),
    ],
);

export const reviews = pgTable("reviews", {
    simReviewKey: text("sim_review_key").primaryKey(),
    verdict: text("verdict").notNull(),
    findings: jsonb("findings").notNull().default([]),
    tapeKeys: text("tape_keys").array().notNull().default([]),
    createdAt: created("created_at"),
});

export const lookReviews = pgTable("look_reviews", {
    lookReviewKey: text("look_review_key").primaryKey(),
    findings: jsonb("findings").notNull().default([]),
});

export const turns = pgTable(
    "turns",
    {
        id: uuid("id").primaryKey().defaultRandom(),
        familyId: familyId(),
        childId: uuid("child_id")
            .notNull()
            .references(() => children.id, { onDelete: "cascade" }),
        gameId: uuid("game_id")
            .notNull()
            .references(() => games.id, { onDelete: "cascade" }),
        requestId: uuid("request_id").notNull(),
        bodySha256: text("body_sha256"),
        state: text("state").notNull().default("started"),
        baseVersion: uuid("base_version").references(() => versions.id),
        versionId: uuid("version_id").references(() => versions.id),
        class: text("class"),
        handler: text("handler"),
        models: text("models").array().notNull().default([]),
        tokens: jsonb("tokens").notNull().default({}),
        costUsd: numeric("cost_usd").notNull().default("0"),
        latency: jsonb("latency").notNull().default({}),
        createdAt: created("created_at"),
    },
    (t) => [
        ownChild("turns_child_id_family_id_fk", t.childId, t.familyId),
        unique("turns_child_id_request_id_key").on(t.childId, t.requestId),
        index("turns_child_created").on(t.childId, t.createdAt),
        index("turns_game_created").on(t.gameId, t.createdAt),
        singleFamily("turns"),
    ],
);

export const turnEvents = pgTable(
    "turn_events",
    {
        familyId: familyId(),
        turnId: uuid("turn_id")
            .notNull()
            .references(() => turns.id, { onDelete: "cascade" }),
        seq: integer("seq").notNull(),
        kind: text("kind").notNull(),
        payload: jsonb("payload").notNull().default({}),
        createdAt: created("created_at"),
    },
    (t) => [primaryKey({ columns: [t.turnId, t.seq] }), singleFamily("turn_events")],
);

export const shares = pgTable(
    "shares",
    {
        id: uuid("id").primaryKey().defaultRandom(),
        familyId: familyId(),
        versionId: uuid("version_id")
            .notNull()
            .references(() => versions.id, { onDelete: "cascade" }),
        scope: text("scope").notNull().default("family"),
        state: text("state").notNull().default("pending"),
        approver: uuid("approver"),
        expiresAt: stamp("expires_at"),
        bundleKey: text("bundle_key"),
        kid: text("kid"),
        friendshipId: uuid("friendship_id").references((): AnyPgColumn => friendships.id, {
            onDelete: "cascade",
        }),
    },
    (t) => [index("shares_state_expires").on(t.state, t.expiresAt), singleFamily("shares")],
);

export const reports = pgTable(
    "reports",
    {
        id: uuid("id").primaryKey().defaultRandom(),
        versionId: uuid("version_id")
            .notNull()
            .references(() => versions.id, { onDelete: "cascade" }),
        reason: text("reason").notNull(),
        state: text("state").notNull().default("open"),
        decision: text("decision"),
        moderator: uuid("moderator"),
        createdAt: created("created_at"),
    },
    (t) => [index("reports_state_created").on(t.state, t.createdAt)],
);

export const deletionRequests = pgTable(
    "deletion_requests",
    {
        id: uuid("id").primaryKey().defaultRandom(),
        familyId: familyId(),
        scope: text("scope").notNull().default("family"),
        requestedAt: created("requested_at"),
        dueAt: stamp("due_at")
            .notNull()
            .default(sql`now() + interval '30 days'`),
        state: text("state").notNull().default("open"),
    },
    () => [singleFamily("deletion_requests")],
);

export const jobs = pgTable(
    "jobs",
    {
        id: uuid("id").primaryKey().defaultRandom(),
        kind: text("kind").notNull(),
        key: text("key").notNull(),
        runAt: created("run_at"),
        attempts: integer("attempts").notNull().default(0),
        state: text("state").notNull().default("queued"),
        payload: jsonb("payload").notNull().default({}),
        lastError: text("last_error"),
    },
    (t) => [
        unique("jobs_kind_key_key").on(t.kind, t.key),
        index("jobs_state_run_at").on(t.state, t.runAt),
        check("jobs_state_check", sql`${t.state} in ('queued', 'claimed', 'done', 'failed')`),
    ],
);

export const friendshipState = pgEnum("friendship_state", ["pending", "active", "ended"]);

export const friendshipEndReason = pgEnum("friendship_end_reason", [
    "revoked",
    "blocked",
    "reported",
    "deleted",
]);

export const reportReason = pgEnum("report_reason", [
    "unkind",
    "made_me_feel_bad",
    "cheated",
    "something_else",
]);

export const playCards = pgTable(
    "play_cards",
    {
        childId: uuid("child_id")
            .primaryKey()
            .references(() => children.id, { onDelete: "cascade" }),
        familyId: familyId(),
        playNameEnc: bytea("play_name_enc"),
        avatar: jsonb("avatar").notNull().default({}),
        approvedBy: uuid("approved_by"),
        approvedAt: stamp("approved_at"),
        updatedAt: created("updated_at"),
    },
    (t) => [
        foreignKey({
            name: "play_cards_child_id_family_id_fk",
            columns: [t.childId, t.familyId],
            foreignColumns: [children.id, children.familyId],
        }).onDelete("cascade"),
        index("play_cards_family").on(t.familyId),
        singleFamily("play_cards"),
        pgPolicy("play_cards_friend_read", {
            as: "permissive",
            for: "select",
            to: "public",
            using: sql`exists (
                select 1 from friendships f
                 where f.state = 'active'
                   and ((f.child_a = play_cards.child_id and f.family_b = ${currentFamily})
                     or (f.child_b = play_cards.child_id and f.family_a = ${currentFamily}))
            )`,
        }),
    ],
);

export const friendInvites = pgTable(
    "friend_invites",
    {
        id: uuid("id").primaryKey().defaultRandom(),
        familyId: familyId(),
        childId: uuid("child_id")
            .notNull()
            .references(() => children.id, { onDelete: "cascade" }),
        codeHash: text("code_hash").notNull().unique("friend_invites_code_hash_key"),
        createdBy: uuid("created_by"),
        createdAt: created("created_at"),
        expiresAt: stamp("expires_at")
            .notNull()
            .default(sql`now() + interval '72 hours'`),
        usedAt: stamp("used_at"),
    },
    (t) => [
        ownChild("friend_invites_child_id_family_id_fk", t.childId, t.familyId),
        singleFamily("friend_invites"),
    ],
);

const eitherFamily = sql`family_a = ${currentFamily} or family_b = ${currentFamily}`;

// A link table: it names two families and either may read it. Rows are kept as history, so no
// family deletes one. A trigger (migration 0003) lets a family set only its own side's approval,
// and the check makes a friendship active only once both sides approved (live-play.md 3.3).
export const friendships = pgTable(
    "friendships",
    {
        id: uuid("id").primaryKey().defaultRandom(),
        childA: uuid("child_a")
            .notNull()
            .references(() => children.id, { onDelete: "cascade" }),
        familyA: uuid("family_a")
            .notNull()
            .references(() => families.id, { onDelete: "cascade" }),
        childB: uuid("child_b")
            .notNull()
            .references(() => children.id, { onDelete: "cascade" }),
        familyB: uuid("family_b")
            .notNull()
            .references(() => families.id, { onDelete: "cascade" }),
        state: friendshipState("state").notNull().default("pending"),
        approvedABy: uuid("approved_a_by"),
        approvedAAt: stamp("approved_a_at"),
        approvedBBy: uuid("approved_b_by"),
        approvedBAt: stamp("approved_b_at"),
        endedAt: stamp("ended_at"),
        endedReason: friendshipEndReason("ended_reason"),
        createdAt: created("created_at"),
    },
    (t) => [
        check(
            "friendships_check",
            sql`(${t.state} = 'ended') = (${t.endedAt} is not null and ${t.endedReason} is not null)`,
        ),
        check("friendships_ordered", sql`${t.childA} < ${t.childB}`),
        check(
            "friendships_approved",
            sql`${t.state} <> 'active' or (${t.approvedAAt} is not null and ${t.approvedBAt} is not null)`,
        ),
        foreignKey({
            name: "friendships_child_a_family_a_fk",
            columns: [t.childA, t.familyA],
            foreignColumns: [children.id, children.familyId],
        }).onDelete("cascade"),
        foreignKey({
            name: "friendships_child_b_family_b_fk",
            columns: [t.childB, t.familyB],
            foreignColumns: [children.id, children.familyId],
        }).onDelete("cascade"),
        uniqueIndex("friendships_open_pair")
            .on(t.childA, t.childB)
            .where(sql`${t.state} <> 'ended'`),
        index("friendships_pair").on(t.childA, t.childB),
        index("friendships_family_a").on(t.familyA),
        index("friendships_family_b").on(t.familyB),
        pgPolicy("friendships_either_family", {
            as: "permissive",
            for: "select",
            to: "public",
            using: eitherFamily,
        }),
        pgPolicy("friendships_either_family_insert", {
            as: "permissive",
            for: "insert",
            to: "public",
            withCheck: eitherFamily,
        }),
        pgPolicy("friendships_either_family_update", {
            as: "permissive",
            for: "update",
            to: "public",
            using: eitherFamily,
            withCheck: eitherFamily,
        }),
    ],
);

export const blocks = pgTable(
    "blocks",
    {
        familyId: familyId(),
        childId: uuid("child_id")
            .notNull()
            .references(() => children.id, { onDelete: "cascade" }),
        blockedChildId: uuid("blocked_child_id")
            .notNull()
            .references(() => children.id, { onDelete: "cascade" }),
        by: uuid("by"),
        at: created("at"),
    },
    (t) => [
        primaryKey({ columns: [t.childId, t.blockedChildId] }),
        ownChild("blocks_child_id_family_id_fk", t.childId, t.familyId),
        singleFamily("blocks"),
    ],
);

// seated_sessions and seat_allowed (migration 0001) run as the schema's owner, so the policies on
// sessions and session_seats can ask about seats without reading under themselves. Both answer
// only for the family app.family names.
const seated = sql`(select seated_sessions(${currentFamily}))`;

// A link table: a family reads the sessions it has a seat in. The live layer writes them.
export const sessions = pgTable(
    "sessions",
    {
        id: uuid("id").primaryKey().defaultRandom(),
        roomId: uuid("room_id").notNull().defaultRandom(),
        gameVersionId: uuid("game_version_id").references(() => versions.id, {
            onDelete: "set null",
        }),
        engineBuild: text("engine_build").notNull().default(""),
        inputDelaySteps: integer("input_delay_steps").notNull().default(0),
        confirmDeadlineSteps: integer("confirm_deadline_steps").notNull().default(0),
        startedAt: created("started_at"),
        endedAt: stamp("ended_at"),
        endReason: text("end_reason"),
    },
    () => [
        pgPolicy("sessions_seated", {
            as: "permissive",
            for: "select",
            to: "public",
            using: sql`id in ${seated}`,
        }),
    ],
);

// A link table: every seat of a family's sessions. Families reach it only through the
// app.session_seats view (migration 0003), which hides family_id on seats that aren't the current
// family's. A family writes only its own seats, so family_id defaults to it, and takes a seat
// only in a session of its own game, one it already sits in, or one a friend sits in through the
// active friendship the seat names (live-play.md 3.2 and 4.2).
export const sessionSeats = pgTable(
    "session_seats",
    {
        sessionId: uuid("session_id")
            .notNull()
            .references(() => sessions.id, { onDelete: "cascade" }),
        seat: smallint("seat").notNull(),
        familyId: uuid("family_id")
            .notNull()
            .default(currentFamily)
            .references(() => families.id, { onDelete: "cascade" }),
        childId: uuid("child_id")
            .notNull()
            .references(() => children.id, { onDelete: "cascade" }),
        friendshipId: uuid("friendship_id").references(() => friendships.id, {
            onDelete: "set null",
        }),
        result: jsonb("result"),
    },
    (t) => [
        primaryKey({ columns: [t.sessionId, t.seat] }),
        foreignKey({
            name: "session_seats_child_id_family_id_fk",
            columns: [t.childId, t.familyId],
            foreignColumns: [children.id, children.familyId],
        }).onDelete("cascade"),
        index("session_seats_family").on(t.familyId),
        pgPolicy("session_seats_seated", {
            as: "permissive",
            for: "select",
            to: "public",
            using: sql`session_id in ${seated}`,
        }),
        pgPolicy("session_seats_own_insert", {
            as: "permissive",
            for: "insert",
            to: "public",
            withCheck: sql`family_id = ${currentFamily} and seat_allowed(session_id, child_id, friendship_id)`,
        }),
        pgPolicy("session_seats_own_update", {
            as: "permissive",
            for: "update",
            to: "public",
            using: sql`family_id = ${currentFamily}`,
            withCheck: sql`family_id = ${currentFamily} and session_id in ${seated}`,
        }),
        pgPolicy("session_seats_own_delete", {
            as: "permissive",
            for: "delete",
            to: "public",
            using: sql`family_id = ${currentFamily}`,
        }),
    ],
);

// A link table: only the reporting family reads its reports.
export const friendReports = pgTable(
    "friend_reports",
    {
        id: uuid("id").primaryKey().defaultRandom(),
        reporterFamily: uuid("reporter_family")
            .notNull()
            .references(() => families.id, { onDelete: "cascade" }),
        reporterChild: uuid("reporter_child")
            .notNull()
            .references(() => children.id, { onDelete: "cascade" }),
        subjectFamily: uuid("subject_family")
            .notNull()
            .references(() => families.id, { onDelete: "cascade" }),
        subjectChild: uuid("subject_child")
            .notNull()
            .references(() => children.id, { onDelete: "cascade" }),
        sessionId: uuid("session_id").references(() => sessions.id, { onDelete: "set null" }),
        reason: reportReason("reason").notNull(),
        guardianNoteEnc: bytea("guardian_note_enc"),
        state: text("state").notNull().default("open"),
        decision: text("decision"),
        moderator: uuid("moderator"),
        createdAt: created("created_at"),
        closedAt: stamp("closed_at"),
    },
    (t) => [
        ownChild("friend_reports_reporter_fk", t.reporterChild, t.reporterFamily),
        ownChild("friend_reports_subject_fk", t.subjectChild, t.subjectFamily),
        index("friend_reports_state_created").on(t.state, t.createdAt),
        pgPolicy("friend_reports_reporter", {
            as: "permissive",
            for: "all",
            to: "public",
            using: sql`reporter_family = ${currentFamily}`,
            withCheck: sql`reporter_family = ${currentFamily}`,
        }),
    ],
);
