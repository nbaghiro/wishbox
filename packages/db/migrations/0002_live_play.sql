CREATE TYPE "public"."friendship_end_reason" AS ENUM('revoked', 'blocked', 'reported', 'deleted');--> statement-breakpoint
CREATE TYPE "public"."friendship_state" AS ENUM('pending', 'active', 'ended');--> statement-breakpoint
CREATE TYPE "public"."report_reason" AS ENUM('unkind', 'made_me_feel_bad', 'cheated', 'something_else');--> statement-breakpoint
CREATE TABLE "blocks" (
	"family_id" uuid NOT NULL,
	"child_id" uuid NOT NULL,
	"blocked_child_id" uuid NOT NULL,
	"by" uuid,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "blocks_child_id_blocked_child_id_pk" PRIMARY KEY("child_id","blocked_child_id")
);
--> statement-breakpoint
ALTER TABLE "blocks" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "friend_invites" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"family_id" uuid NOT NULL,
	"child_id" uuid NOT NULL,
	"code_hash" text NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone DEFAULT now() + interval '72 hours' NOT NULL,
	"used_at" timestamp with time zone,
	CONSTRAINT "friend_invites_code_hash_key" UNIQUE("code_hash")
);
--> statement-breakpoint
ALTER TABLE "friend_invites" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "friend_reports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"reporter_family" uuid NOT NULL,
	"reporter_child" uuid NOT NULL,
	"subject_family" uuid NOT NULL,
	"subject_child" uuid NOT NULL,
	"session_id" uuid,
	"reason" "report_reason" NOT NULL,
	"guardian_note_enc" "bytea",
	"state" text DEFAULT 'open' NOT NULL,
	"decision" text,
	"moderator" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"closed_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "friend_reports" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "friendships" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"child_a" uuid NOT NULL,
	"family_a" uuid NOT NULL,
	"child_b" uuid NOT NULL,
	"family_b" uuid NOT NULL,
	"state" "friendship_state" DEFAULT 'pending' NOT NULL,
	"approved_a_by" uuid,
	"approved_a_at" timestamp with time zone,
	"approved_b_by" uuid,
	"approved_b_at" timestamp with time zone,
	"ended_at" timestamp with time zone,
	"ended_reason" "friendship_end_reason",
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "friendships_check" CHECK (("friendships"."state" = 'ended') = ("friendships"."ended_at" is not null and "friendships"."ended_reason" is not null)),
	CONSTRAINT "friendships_approved" CHECK ("friendships"."state" <> 'active' or ("friendships"."approved_a_at" is not null and "friendships"."approved_b_at" is not null))
);
--> statement-breakpoint
ALTER TABLE "friendships" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "play_cards" (
	"child_id" uuid PRIMARY KEY NOT NULL,
	"family_id" uuid NOT NULL,
	"play_name_enc" "bytea",
	"avatar" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"approved_by" uuid,
	"approved_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "play_cards" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "session_seats" (
	"session_id" uuid NOT NULL,
	"seat" smallint NOT NULL,
	"family_id" uuid DEFAULT nullif(current_setting('app.family', true), '')::uuid NOT NULL,
	"child_id" uuid NOT NULL,
	"friendship_id" uuid,
	"result" jsonb,
	CONSTRAINT "session_seats_session_id_seat_pk" PRIMARY KEY("session_id","seat")
);
--> statement-breakpoint
ALTER TABLE "session_seats" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"room_id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"game_version_id" uuid NOT NULL,
	"engine_build" text DEFAULT '' NOT NULL,
	"input_delay_steps" integer DEFAULT 0 NOT NULL,
	"confirm_deadline_steps" integer DEFAULT 0 NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ended_at" timestamp with time zone,
	"end_reason" text
);
--> statement-breakpoint
ALTER TABLE "sessions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "shares" ADD COLUMN "friendship_id" uuid;--> statement-breakpoint
ALTER TABLE "children" ADD CONSTRAINT "children_id_family_id_key" UNIQUE("id","family_id");--> statement-breakpoint
ALTER TABLE "blocks" ADD CONSTRAINT "blocks_family_id_families_id_fk" FOREIGN KEY ("family_id") REFERENCES "public"."families"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blocks" ADD CONSTRAINT "blocks_child_id_children_id_fk" FOREIGN KEY ("child_id") REFERENCES "public"."children"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blocks" ADD CONSTRAINT "blocks_blocked_child_id_children_id_fk" FOREIGN KEY ("blocked_child_id") REFERENCES "public"."children"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "friend_invites" ADD CONSTRAINT "friend_invites_family_id_families_id_fk" FOREIGN KEY ("family_id") REFERENCES "public"."families"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "friend_invites" ADD CONSTRAINT "friend_invites_child_id_children_id_fk" FOREIGN KEY ("child_id") REFERENCES "public"."children"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "friend_reports" ADD CONSTRAINT "friend_reports_reporter_family_families_id_fk" FOREIGN KEY ("reporter_family") REFERENCES "public"."families"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "friend_reports" ADD CONSTRAINT "friend_reports_reporter_child_children_id_fk" FOREIGN KEY ("reporter_child") REFERENCES "public"."children"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "friend_reports" ADD CONSTRAINT "friend_reports_subject_family_families_id_fk" FOREIGN KEY ("subject_family") REFERENCES "public"."families"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "friend_reports" ADD CONSTRAINT "friend_reports_subject_child_children_id_fk" FOREIGN KEY ("subject_child") REFERENCES "public"."children"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "friend_reports" ADD CONSTRAINT "friend_reports_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "friendships" ADD CONSTRAINT "friendships_child_a_children_id_fk" FOREIGN KEY ("child_a") REFERENCES "public"."children"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "friendships" ADD CONSTRAINT "friendships_family_a_families_id_fk" FOREIGN KEY ("family_a") REFERENCES "public"."families"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "friendships" ADD CONSTRAINT "friendships_child_b_children_id_fk" FOREIGN KEY ("child_b") REFERENCES "public"."children"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "friendships" ADD CONSTRAINT "friendships_family_b_families_id_fk" FOREIGN KEY ("family_b") REFERENCES "public"."families"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "friendships" ADD CONSTRAINT "friendships_child_a_family_a_fk" FOREIGN KEY ("child_a","family_a") REFERENCES "public"."children"("id","family_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "friendships" ADD CONSTRAINT "friendships_child_b_family_b_fk" FOREIGN KEY ("child_b","family_b") REFERENCES "public"."children"("id","family_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "play_cards" ADD CONSTRAINT "play_cards_child_id_children_id_fk" FOREIGN KEY ("child_id") REFERENCES "public"."children"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "play_cards" ADD CONSTRAINT "play_cards_family_id_families_id_fk" FOREIGN KEY ("family_id") REFERENCES "public"."families"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "play_cards" ADD CONSTRAINT "play_cards_child_id_family_id_fk" FOREIGN KEY ("child_id","family_id") REFERENCES "public"."children"("id","family_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session_seats" ADD CONSTRAINT "session_seats_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session_seats" ADD CONSTRAINT "session_seats_family_id_families_id_fk" FOREIGN KEY ("family_id") REFERENCES "public"."families"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session_seats" ADD CONSTRAINT "session_seats_child_id_children_id_fk" FOREIGN KEY ("child_id") REFERENCES "public"."children"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session_seats" ADD CONSTRAINT "session_seats_friendship_id_friendships_id_fk" FOREIGN KEY ("friendship_id") REFERENCES "public"."friendships"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session_seats" ADD CONSTRAINT "session_seats_child_id_family_id_fk" FOREIGN KEY ("child_id","family_id") REFERENCES "public"."children"("id","family_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_game_version_id_versions_id_fk" FOREIGN KEY ("game_version_id") REFERENCES "public"."versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "friend_reports_state_created" ON "friend_reports" USING btree ("state","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "friendships_open_pair" ON "friendships" USING btree ("child_a","child_b") WHERE "friendships"."state" <> 'ended';--> statement-breakpoint
CREATE INDEX "friendships_pair" ON "friendships" USING btree ("child_a","child_b");--> statement-breakpoint
CREATE INDEX "friendships_family_a" ON "friendships" USING btree ("family_a");--> statement-breakpoint
CREATE INDEX "friendships_family_b" ON "friendships" USING btree ("family_b");--> statement-breakpoint
CREATE INDEX "play_cards_family" ON "play_cards" USING btree ("family_id");--> statement-breakpoint
CREATE INDEX "session_seats_family" ON "session_seats" USING btree ("family_id");--> statement-breakpoint
ALTER TABLE "shares" ADD CONSTRAINT "shares_friendship_id_friendships_id_fk" FOREIGN KEY ("friendship_id") REFERENCES "public"."friendships"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "blocks_family" ON "blocks" AS PERMISSIVE FOR ALL TO public USING (family_id = nullif(current_setting('app.family', true), '')::uuid) WITH CHECK (family_id = nullif(current_setting('app.family', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "friend_invites_family" ON "friend_invites" AS PERMISSIVE FOR ALL TO public USING (family_id = nullif(current_setting('app.family', true), '')::uuid) WITH CHECK (family_id = nullif(current_setting('app.family', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "friend_reports_reporter" ON "friend_reports" AS PERMISSIVE FOR ALL TO public USING (reporter_family = nullif(current_setting('app.family', true), '')::uuid) WITH CHECK (reporter_family = nullif(current_setting('app.family', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "friendships_either_family" ON "friendships" AS PERMISSIVE FOR SELECT TO public USING (family_a = nullif(current_setting('app.family', true), '')::uuid or family_b = nullif(current_setting('app.family', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "friendships_either_family_insert" ON "friendships" AS PERMISSIVE FOR INSERT TO public WITH CHECK (family_a = nullif(current_setting('app.family', true), '')::uuid or family_b = nullif(current_setting('app.family', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "friendships_either_family_update" ON "friendships" AS PERMISSIVE FOR UPDATE TO public USING (family_a = nullif(current_setting('app.family', true), '')::uuid or family_b = nullif(current_setting('app.family', true), '')::uuid) WITH CHECK (family_a = nullif(current_setting('app.family', true), '')::uuid or family_b = nullif(current_setting('app.family', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "play_cards_family" ON "play_cards" AS PERMISSIVE FOR ALL TO public USING (family_id = nullif(current_setting('app.family', true), '')::uuid) WITH CHECK (family_id = nullif(current_setting('app.family', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "play_cards_friend_read" ON "play_cards" AS PERMISSIVE FOR SELECT TO public USING (exists (
                select 1 from friendships f
                 where f.state = 'active'
                   and ((f.child_a = play_cards.child_id and f.family_b = nullif(current_setting('app.family', true), '')::uuid)
                     or (f.child_b = play_cards.child_id and f.family_a = nullif(current_setting('app.family', true), '')::uuid))
            ));--> statement-breakpoint
CREATE POLICY "session_seats_seated" ON "session_seats" AS PERMISSIVE FOR SELECT TO public USING (session_id in (select seated_sessions(nullif(current_setting('app.family', true), '')::uuid)));--> statement-breakpoint
CREATE POLICY "session_seats_own_insert" ON "session_seats" AS PERMISSIVE FOR INSERT TO public WITH CHECK (family_id = nullif(current_setting('app.family', true), '')::uuid and seat_allowed(session_id, child_id, friendship_id));--> statement-breakpoint
CREATE POLICY "session_seats_own_update" ON "session_seats" AS PERMISSIVE FOR UPDATE TO public USING (family_id = nullif(current_setting('app.family', true), '')::uuid) WITH CHECK (family_id = nullif(current_setting('app.family', true), '')::uuid and session_id in (select seated_sessions(nullif(current_setting('app.family', true), '')::uuid)));--> statement-breakpoint
CREATE POLICY "session_seats_own_delete" ON "session_seats" AS PERMISSIVE FOR DELETE TO public USING (family_id = nullif(current_setting('app.family', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "sessions_seated" ON "sessions" AS PERMISSIVE FOR SELECT TO public USING (id in (select seated_sessions(nullif(current_setting('app.family', true), '')::uuid)));