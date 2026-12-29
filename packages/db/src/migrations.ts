// The schema of eng 9.1 and live-play.md 3.2. Migrations only add: a column or table changes by
// adding the new one, moving readers and writers over, then dropping the old one in a later
// migration (expand and contract).

import type { Migration } from "./index.ts";

const currentFamily = "nullif(current_setting('app.family', true), '')::uuid";

function singleFamily(table: string): string {
    return `alter table ${table} enable row level security;
create policy ${table}_family on ${table} for all
    using (family_id = ${currentFamily})
    with check (family_id = ${currentFamily});`;
}

const familyTables = [
    "children",
    "games",
    "versions",
    "version_blobs",
    "version_traits",
    "turns",
    "turn_events",
    "shares",
    "deletion_requests",
];

const schema = `
create table families (
    id uuid primary key,
    region text not null,
    plan text not null,
    consent_method text,
    consented_at timestamptz,
    data_key_id text not null
);
alter table families enable row level security;
create policy families_own on families for all
    using (id = ${currentFamily})
    with check (id = ${currentFamily});

create table children (
    id uuid primary key default gen_random_uuid(),
    family_id uuid not null references families (id) on delete cascade,
    display_name_enc bytea,
    band text,
    settings jsonb not null default '{}',
    daily_budget_usd numeric not null default 0
);
create index children_family on children (family_id);

create table games (
    id uuid primary key default gen_random_uuid(),
    family_id uuid not null references families (id) on delete cascade,
    child_id uuid not null references children (id) on delete cascade,
    title_enc bytea,
    current_version uuid,
    ptr_seq bigint not null default 0,
    share_state text not null default 'private',
    remix_of uuid
);
create index games_family on games (family_id);

create table versions (
    id uuid primary key default gen_random_uuid(),
    family_id uuid not null references families (id) on delete cascade,
    game_id uuid not null references games (id) on delete cascade,
    n integer not null,
    parent uuid references versions (id),
    sim_hash text,
    look_hash text,
    version_hash text,
    ops jsonb not null default '[]',
    author text,
    surface text,
    turn_id uuid,
    state text not null default 'draft',
    spec_version integer,
    created_at timestamptz not null default now(),
    unique (game_id, n)
);
create index versions_game_created on versions (game_id, created_at);
create index versions_sim_hash on versions (sim_hash);
alter table games add foreign key (current_version) references versions (id);

create table version_blobs (
    family_id uuid not null references families (id) on delete cascade,
    version_id uuid not null references versions (id) on delete cascade,
    blob_key text not null,
    primary key (version_id, blob_key)
);

create table version_traits (
    family_id uuid not null references families (id) on delete cascade,
    version_id uuid not null references versions (id) on delete cascade,
    trait_source_hash text not null,
    primary key (version_id, trait_source_hash)
);
create index version_traits_source on version_traits (trait_source_hash);

create table reviews (
    sim_review_key text primary key,
    verdict text not null,
    findings jsonb not null default '[]',
    tape_keys text[] not null default '{}',
    created_at timestamptz not null default now()
);

create table look_reviews (
    look_review_key text primary key,
    findings jsonb not null default '[]'
);

create table turns (
    id uuid primary key default gen_random_uuid(),
    family_id uuid not null references families (id) on delete cascade,
    child_id uuid not null references children (id) on delete cascade,
    game_id uuid not null references games (id) on delete cascade,
    request_id uuid not null,
    body_sha256 text,
    state text not null default 'started',
    base_version uuid references versions (id),
    version_id uuid references versions (id),
    class text,
    handler text,
    models text[] not null default '{}',
    tokens jsonb not null default '{}',
    cost_usd numeric not null default 0,
    latency jsonb not null default '{}',
    created_at timestamptz not null default now(),
    unique (child_id, request_id)
);
create index turns_child_created on turns (child_id, created_at);
create index turns_game_created on turns (game_id, created_at);
alter table versions add foreign key (turn_id) references turns (id);

create table turn_events (
    family_id uuid not null references families (id) on delete cascade,
    turn_id uuid not null references turns (id) on delete cascade,
    seq integer not null,
    kind text not null,
    payload jsonb not null default '{}',
    created_at timestamptz not null default now(),
    primary key (turn_id, seq)
);

create table shares (
    id uuid primary key default gen_random_uuid(),
    family_id uuid not null references families (id) on delete cascade,
    version_id uuid not null references versions (id) on delete cascade,
    scope text not null default 'family',
    state text not null default 'pending',
    approver uuid,
    expires_at timestamptz,
    bundle_key text,
    kid text,
    friendship_id uuid
);
create index shares_state_expires on shares (state, expires_at);

create table reports (
    id uuid primary key default gen_random_uuid(),
    version_id uuid not null references versions (id) on delete cascade,
    reason text not null,
    state text not null default 'open',
    decision text,
    moderator uuid,
    created_at timestamptz not null default now()
);
create index reports_state_created on reports (state, created_at);

create table deletion_requests (
    id uuid primary key default gen_random_uuid(),
    family_id uuid not null references families (id) on delete cascade,
    scope text not null default 'family',
    requested_at timestamptz not null default now(),
    due_at timestamptz not null default now() + interval '30 days',
    state text not null default 'open'
);

create table jobs (
    id uuid primary key default gen_random_uuid(),
    kind text not null,
    key text not null,
    run_at timestamptz not null default now(),
    attempts integer not null default 0,
    state text not null default 'queued' check (state in ('queued', 'claimed', 'done', 'failed')),
    payload jsonb not null default '{}',
    last_error text,
    unique (kind, key)
);
create index jobs_state_run_at on jobs (state, run_at);

${familyTables.map(singleFamily).join("\n")}
`;

const livePlay = `
create type friendship_state as enum ('pending', 'active', 'ended');
create type friendship_end_reason as enum ('revoked', 'blocked', 'reported', 'deleted');
create type report_reason as enum ('unkind', 'made_me_feel_bad', 'cheated', 'something_else');

create table play_cards (
    child_id uuid primary key references children (id) on delete cascade,
    family_id uuid not null references families (id) on delete cascade,
    play_name_enc bytea,
    avatar jsonb not null default '{}',
    approved_by uuid,
    approved_at timestamptz,
    updated_at timestamptz not null default now()
);
create index play_cards_family on play_cards (family_id);

create table friend_invites (
    id uuid primary key default gen_random_uuid(),
    family_id uuid not null references families (id) on delete cascade,
    child_id uuid not null references children (id) on delete cascade,
    code_hash text not null unique,
    created_by uuid,
    created_at timestamptz not null default now(),
    expires_at timestamptz not null default now() + interval '72 hours',
    used_at timestamptz
);

create table friendships (
    id uuid primary key default gen_random_uuid(),
    child_a uuid not null references children (id) on delete cascade,
    family_a uuid not null references families (id) on delete cascade,
    child_b uuid not null references children (id) on delete cascade,
    family_b uuid not null references families (id) on delete cascade,
    state friendship_state not null default 'pending',
    approved_a_by uuid,
    approved_a_at timestamptz,
    approved_b_by uuid,
    approved_b_at timestamptz,
    ended_at timestamptz,
    ended_reason friendship_end_reason,
    created_at timestamptz not null default now(),
    check ((state = 'ended') = (ended_at is not null and ended_reason is not null))
);
create unique index friendships_open_pair on friendships (child_a, child_b) where state <> 'ended';
create index friendships_pair on friendships (child_a, child_b);
create index friendships_family_a on friendships (family_a);
create index friendships_family_b on friendships (family_b);
alter table shares add foreign key (friendship_id) references friendships (id);

create table blocks (
    family_id uuid not null references families (id) on delete cascade,
    child_id uuid not null references children (id) on delete cascade,
    blocked_child_id uuid not null references children (id) on delete cascade,
    by uuid,
    at timestamptz not null default now(),
    primary key (child_id, blocked_child_id)
);

create table sessions (
    id uuid primary key default gen_random_uuid(),
    room_id uuid not null default gen_random_uuid(),
    game_version_id uuid not null references versions (id),
    engine_build text not null default '',
    input_delay_steps integer not null default 0,
    confirm_deadline_steps integer not null default 0,
    started_at timestamptz not null default now(),
    ended_at timestamptz,
    end_reason text
);

create table session_seats (
    session_id uuid not null references sessions (id) on delete cascade,
    seat smallint not null,
    family_id uuid not null references families (id) on delete cascade,
    child_id uuid not null references children (id) on delete cascade,
    friendship_id uuid references friendships (id),
    result jsonb,
    primary key (session_id, seat)
);
create index session_seats_family on session_seats (family_id);

create table friend_reports (
    id uuid primary key default gen_random_uuid(),
    reporter_family uuid not null references families (id) on delete cascade,
    reporter_child uuid not null references children (id) on delete cascade,
    subject_family uuid not null references families (id) on delete cascade,
    subject_child uuid not null references children (id) on delete cascade,
    session_id uuid references sessions (id),
    reason report_reason not null,
    guardian_note_enc bytea,
    state text not null default 'open',
    decision text,
    moderator uuid,
    created_at timestamptz not null default now(),
    closed_at timestamptz
);
create index friend_reports_state_created on friend_reports (state, created_at);

-- A policy on session_seats can't read session_seats under its own policy, so the sessions a
-- family is seated in come from a function that runs as the schema's owner.
create function seated_sessions(family uuid) returns setof uuid
    language sql stable security definer set search_path = public
    as 'select session_id from session_seats where family_id = family';

${["play_cards", "friend_invites", "blocks"].map(singleFamily).join("\n")}

create policy play_cards_friend_read on play_cards for select
    using (exists (
        select 1 from friendships f
         where f.state = 'active'
           and ((f.child_a = play_cards.child_id and f.family_b = ${currentFamily})
             or (f.child_b = play_cards.child_id and f.family_a = ${currentFamily}))
    ));

alter table friendships enable row level security;
create policy friendships_either_family on friendships for all
    using (family_a = ${currentFamily} or family_b = ${currentFamily})
    with check (family_a = ${currentFamily} or family_b = ${currentFamily});

alter table friend_reports enable row level security;
create policy friend_reports_reporter on friend_reports for all
    using (reporter_family = ${currentFamily})
    with check (reporter_family = ${currentFamily});

alter table sessions enable row level security;
create policy sessions_seated on sessions for all
    using (id in (select seated_sessions(${currentFamily})));

alter table session_seats enable row level security;
create policy session_seats_seated on session_seats for all
    using (session_id in (select seated_sessions(${currentFamily})))
    with check (family_id = ${currentFamily});
`;

export const schemaMigrations: readonly Migration[] = [
    { id: "0001_families", sql: schema },
    { id: "0002_live_play", sql: livePlay },
];
