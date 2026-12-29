-- withFamily runs as wishbox_family whenever the connecting role would skip row-level security, so
-- the policies hold over a superuser's connection too. A role that owns the tables without being a
-- superuser needs membership in wishbox_family to switch to it. Roles belong to the cluster, so a
-- database migrated earlier may have made it already.
DO $$
BEGIN
    CREATE ROLE "wishbox_family" NOLOGIN NOSUPERUSER NOBYPASSRLS;
EXCEPTION
    WHEN duplicate_object OR unique_violation THEN NULL;
END
$$;--> statement-breakpoint
GRANT USAGE ON SCHEMA "public" TO "wishbox_family";--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA "public" TO "wishbox_family";--> statement-breakpoint
ALTER DEFAULT PRIVILEGES IN SCHEMA "public" GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO "wishbox_family";--> statement-breakpoint
-- live-play.md 3.2: a family reads every seat of its sessions, with family_id hidden on the seats
-- of other families. Row-level security can't hide a column, so readers reach session_seats
-- through this view, which the database's search_path finds before public.session_seats. It runs
-- with the reader's rights, so the table's policy still picks the rows. Writes pass through to the
-- table, where family_id defaults to the current family.
CREATE SCHEMA "app";--> statement-breakpoint
CREATE VIEW "app"."session_seats" WITH (security_invoker = true, security_barrier = true) AS
SELECT
    session_id,
    seat,
    CASE WHEN family_id = nullif(current_setting('app.family', true), '')::uuid THEN family_id END
        AS family_id,
    child_id,
    friendship_id,
    result
FROM "public"."session_seats";--> statement-breakpoint
GRANT USAGE ON SCHEMA "app" TO PUBLIC;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON "app"."session_seats" TO PUBLIC;--> statement-breakpoint
DO $$
BEGIN
    EXECUTE format('ALTER DATABASE %I SET search_path = app, public', current_database());
END
$$;
