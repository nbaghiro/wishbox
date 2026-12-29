CREATE TABLE "children" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"family_id" uuid NOT NULL,
	"display_name_enc" "bytea",
	"band" text,
	"settings" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"daily_budget_usd" numeric DEFAULT '0' NOT NULL
);
--> statement-breakpoint
ALTER TABLE "children" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "deletion_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"family_id" uuid NOT NULL,
	"scope" text DEFAULT 'family' NOT NULL,
	"requested_at" timestamp with time zone DEFAULT now() NOT NULL,
	"due_at" timestamp with time zone DEFAULT now() + interval '30 days' NOT NULL,
	"state" text DEFAULT 'open' NOT NULL
);
--> statement-breakpoint
ALTER TABLE "deletion_requests" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "families" (
	"id" uuid PRIMARY KEY NOT NULL,
	"region" text NOT NULL,
	"plan" text NOT NULL,
	"consent_method" text,
	"consented_at" timestamp with time zone,
	"data_key_id" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "families" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "games" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"family_id" uuid NOT NULL,
	"child_id" uuid NOT NULL,
	"title_enc" "bytea",
	"current_version" uuid,
	"ptr_seq" bigint DEFAULT 0 NOT NULL,
	"share_state" text DEFAULT 'private' NOT NULL,
	"remix_of" uuid
);
--> statement-breakpoint
ALTER TABLE "games" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" text NOT NULL,
	"key" text NOT NULL,
	"run_at" timestamp with time zone DEFAULT now() NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"state" text DEFAULT 'queued' NOT NULL,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"last_error" text,
	CONSTRAINT "jobs_kind_key_key" UNIQUE("kind","key"),
	CONSTRAINT "jobs_state_check" CHECK ("jobs"."state" in ('queued', 'claimed', 'done', 'failed'))
);
--> statement-breakpoint
CREATE TABLE "look_reviews" (
	"look_review_key" text PRIMARY KEY NOT NULL,
	"findings" jsonb DEFAULT '[]'::jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "reports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"version_id" uuid NOT NULL,
	"reason" text NOT NULL,
	"state" text DEFAULT 'open' NOT NULL,
	"decision" text,
	"moderator" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "reviews" (
	"sim_review_key" text PRIMARY KEY NOT NULL,
	"verdict" text NOT NULL,
	"findings" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"tape_keys" text[] DEFAULT '{}' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "shares" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"family_id" uuid NOT NULL,
	"version_id" uuid NOT NULL,
	"scope" text DEFAULT 'family' NOT NULL,
	"state" text DEFAULT 'pending' NOT NULL,
	"approver" uuid,
	"expires_at" timestamp with time zone,
	"bundle_key" text,
	"kid" text
);
--> statement-breakpoint
ALTER TABLE "shares" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "turn_events" (
	"family_id" uuid NOT NULL,
	"turn_id" uuid NOT NULL,
	"seq" integer NOT NULL,
	"kind" text NOT NULL,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "turn_events_turn_id_seq_pk" PRIMARY KEY("turn_id","seq")
);
--> statement-breakpoint
ALTER TABLE "turn_events" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "turns" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"family_id" uuid NOT NULL,
	"child_id" uuid NOT NULL,
	"game_id" uuid NOT NULL,
	"request_id" uuid NOT NULL,
	"body_sha256" text,
	"state" text DEFAULT 'started' NOT NULL,
	"base_version" uuid,
	"version_id" uuid,
	"class" text,
	"handler" text,
	"models" text[] DEFAULT '{}' NOT NULL,
	"tokens" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"cost_usd" numeric DEFAULT '0' NOT NULL,
	"latency" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "turns_child_id_request_id_key" UNIQUE("child_id","request_id")
);
--> statement-breakpoint
ALTER TABLE "turns" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "version_blobs" (
	"family_id" uuid NOT NULL,
	"version_id" uuid NOT NULL,
	"blob_key" text NOT NULL,
	CONSTRAINT "version_blobs_version_id_blob_key_pk" PRIMARY KEY("version_id","blob_key")
);
--> statement-breakpoint
ALTER TABLE "version_blobs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "version_traits" (
	"family_id" uuid NOT NULL,
	"version_id" uuid NOT NULL,
	"trait_source_hash" text NOT NULL,
	CONSTRAINT "version_traits_version_id_trait_source_hash_pk" PRIMARY KEY("version_id","trait_source_hash")
);
--> statement-breakpoint
ALTER TABLE "version_traits" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"family_id" uuid NOT NULL,
	"game_id" uuid NOT NULL,
	"n" integer NOT NULL,
	"parent" uuid,
	"sim_hash" text,
	"look_hash" text,
	"version_hash" text,
	"ops" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"author" text,
	"surface" text,
	"turn_id" uuid,
	"state" text DEFAULT 'draft' NOT NULL,
	"spec_version" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "versions_game_id_n_key" UNIQUE("game_id","n")
);
--> statement-breakpoint
ALTER TABLE "versions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "children" ADD CONSTRAINT "children_family_id_families_id_fk" FOREIGN KEY ("family_id") REFERENCES "public"."families"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deletion_requests" ADD CONSTRAINT "deletion_requests_family_id_families_id_fk" FOREIGN KEY ("family_id") REFERENCES "public"."families"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "games" ADD CONSTRAINT "games_family_id_families_id_fk" FOREIGN KEY ("family_id") REFERENCES "public"."families"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "games" ADD CONSTRAINT "games_child_id_children_id_fk" FOREIGN KEY ("child_id") REFERENCES "public"."children"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "games" ADD CONSTRAINT "games_current_version_versions_id_fk" FOREIGN KEY ("current_version") REFERENCES "public"."versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reports" ADD CONSTRAINT "reports_version_id_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shares" ADD CONSTRAINT "shares_family_id_families_id_fk" FOREIGN KEY ("family_id") REFERENCES "public"."families"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shares" ADD CONSTRAINT "shares_version_id_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "turn_events" ADD CONSTRAINT "turn_events_family_id_families_id_fk" FOREIGN KEY ("family_id") REFERENCES "public"."families"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "turn_events" ADD CONSTRAINT "turn_events_turn_id_turns_id_fk" FOREIGN KEY ("turn_id") REFERENCES "public"."turns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "turns" ADD CONSTRAINT "turns_family_id_families_id_fk" FOREIGN KEY ("family_id") REFERENCES "public"."families"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "turns" ADD CONSTRAINT "turns_child_id_children_id_fk" FOREIGN KEY ("child_id") REFERENCES "public"."children"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "turns" ADD CONSTRAINT "turns_game_id_games_id_fk" FOREIGN KEY ("game_id") REFERENCES "public"."games"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "turns" ADD CONSTRAINT "turns_base_version_versions_id_fk" FOREIGN KEY ("base_version") REFERENCES "public"."versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "turns" ADD CONSTRAINT "turns_version_id_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "version_blobs" ADD CONSTRAINT "version_blobs_family_id_families_id_fk" FOREIGN KEY ("family_id") REFERENCES "public"."families"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "version_blobs" ADD CONSTRAINT "version_blobs_version_id_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "version_traits" ADD CONSTRAINT "version_traits_family_id_families_id_fk" FOREIGN KEY ("family_id") REFERENCES "public"."families"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "version_traits" ADD CONSTRAINT "version_traits_version_id_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "versions" ADD CONSTRAINT "versions_family_id_families_id_fk" FOREIGN KEY ("family_id") REFERENCES "public"."families"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "versions" ADD CONSTRAINT "versions_game_id_games_id_fk" FOREIGN KEY ("game_id") REFERENCES "public"."games"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "versions" ADD CONSTRAINT "versions_parent_versions_id_fk" FOREIGN KEY ("parent") REFERENCES "public"."versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "versions" ADD CONSTRAINT "versions_turn_id_turns_id_fk" FOREIGN KEY ("turn_id") REFERENCES "public"."turns"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "children_family" ON "children" USING btree ("family_id");--> statement-breakpoint
CREATE INDEX "games_family" ON "games" USING btree ("family_id");--> statement-breakpoint
CREATE INDEX "jobs_state_run_at" ON "jobs" USING btree ("state","run_at");--> statement-breakpoint
CREATE INDEX "reports_state_created" ON "reports" USING btree ("state","created_at");--> statement-breakpoint
CREATE INDEX "shares_state_expires" ON "shares" USING btree ("state","expires_at");--> statement-breakpoint
CREATE INDEX "turns_child_created" ON "turns" USING btree ("child_id","created_at");--> statement-breakpoint
CREATE INDEX "turns_game_created" ON "turns" USING btree ("game_id","created_at");--> statement-breakpoint
CREATE INDEX "version_traits_source" ON "version_traits" USING btree ("trait_source_hash");--> statement-breakpoint
CREATE INDEX "versions_game_created" ON "versions" USING btree ("game_id","created_at");--> statement-breakpoint
CREATE INDEX "versions_sim_hash" ON "versions" USING btree ("sim_hash");--> statement-breakpoint
CREATE POLICY "children_family" ON "children" AS PERMISSIVE FOR ALL TO public USING (family_id = nullif(current_setting('app.family', true), '')::uuid) WITH CHECK (family_id = nullif(current_setting('app.family', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "deletion_requests_family" ON "deletion_requests" AS PERMISSIVE FOR ALL TO public USING (family_id = nullif(current_setting('app.family', true), '')::uuid) WITH CHECK (family_id = nullif(current_setting('app.family', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "families_own" ON "families" AS PERMISSIVE FOR ALL TO public USING (id = nullif(current_setting('app.family', true), '')::uuid) WITH CHECK (id = nullif(current_setting('app.family', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "games_family" ON "games" AS PERMISSIVE FOR ALL TO public USING (family_id = nullif(current_setting('app.family', true), '')::uuid) WITH CHECK (family_id = nullif(current_setting('app.family', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "shares_family" ON "shares" AS PERMISSIVE FOR ALL TO public USING (family_id = nullif(current_setting('app.family', true), '')::uuid) WITH CHECK (family_id = nullif(current_setting('app.family', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "turn_events_family" ON "turn_events" AS PERMISSIVE FOR ALL TO public USING (family_id = nullif(current_setting('app.family', true), '')::uuid) WITH CHECK (family_id = nullif(current_setting('app.family', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "turns_family" ON "turns" AS PERMISSIVE FOR ALL TO public USING (family_id = nullif(current_setting('app.family', true), '')::uuid) WITH CHECK (family_id = nullif(current_setting('app.family', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "version_blobs_family" ON "version_blobs" AS PERMISSIVE FOR ALL TO public USING (family_id = nullif(current_setting('app.family', true), '')::uuid) WITH CHECK (family_id = nullif(current_setting('app.family', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "version_traits_family" ON "version_traits" AS PERMISSIVE FOR ALL TO public USING (family_id = nullif(current_setting('app.family', true), '')::uuid) WITH CHECK (family_id = nullif(current_setting('app.family', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "versions_family" ON "versions" AS PERMISSIVE FOR ALL TO public USING (family_id = nullif(current_setting('app.family', true), '')::uuid) WITH CHECK (family_id = nullif(current_setting('app.family', true), '')::uuid);