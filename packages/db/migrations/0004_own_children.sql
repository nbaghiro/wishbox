ALTER TABLE "friend_reports" DROP CONSTRAINT "friend_reports_session_id_sessions_id_fk";
--> statement-breakpoint
ALTER TABLE "session_seats" DROP CONSTRAINT "session_seats_friendship_id_friendships_id_fk";
--> statement-breakpoint
ALTER TABLE "sessions" DROP CONSTRAINT "sessions_game_version_id_versions_id_fk";
--> statement-breakpoint
ALTER TABLE "shares" DROP CONSTRAINT "shares_friendship_id_friendships_id_fk";
--> statement-breakpoint
ALTER TABLE "sessions" ALTER COLUMN "game_version_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "blocks" ADD CONSTRAINT "blocks_child_id_family_id_fk" FOREIGN KEY ("child_id","family_id") REFERENCES "public"."children"("id","family_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "friend_invites" ADD CONSTRAINT "friend_invites_child_id_family_id_fk" FOREIGN KEY ("child_id","family_id") REFERENCES "public"."children"("id","family_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "friend_reports" ADD CONSTRAINT "friend_reports_reporter_fk" FOREIGN KEY ("reporter_child","reporter_family") REFERENCES "public"."children"("id","family_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "friend_reports" ADD CONSTRAINT "friend_reports_subject_fk" FOREIGN KEY ("subject_child","subject_family") REFERENCES "public"."children"("id","family_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "friend_reports" ADD CONSTRAINT "friend_reports_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "games" ADD CONSTRAINT "games_child_id_family_id_fk" FOREIGN KEY ("child_id","family_id") REFERENCES "public"."children"("id","family_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session_seats" ADD CONSTRAINT "session_seats_friendship_id_friendships_id_fk" FOREIGN KEY ("friendship_id") REFERENCES "public"."friendships"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_game_version_id_versions_id_fk" FOREIGN KEY ("game_version_id") REFERENCES "public"."versions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shares" ADD CONSTRAINT "shares_friendship_id_friendships_id_fk" FOREIGN KEY ("friendship_id") REFERENCES "public"."friendships"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "turns" ADD CONSTRAINT "turns_child_id_family_id_fk" FOREIGN KEY ("child_id","family_id") REFERENCES "public"."children"("id","family_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "friendships" ADD CONSTRAINT "friendships_ordered" CHECK ("friendships"."child_a" < "friendships"."child_b");