-- withFamily runs as wishbox_family whenever the connecting role would skip row-level security, so
-- the policies hold over a superuser's connection too. A role that owns the tables without being a
-- superuser needs membership in wishbox_family to switch to it. wishbox_seats owns the
-- app.session_seats view below. Roles belong to the cluster, so a database migrated earlier may
-- have made them already.
DO $$
BEGIN
    CREATE ROLE "wishbox_family" NOLOGIN NOSUPERUSER NOBYPASSRLS;
EXCEPTION
    WHEN duplicate_object OR unique_violation THEN NULL;
END
$$;--> statement-breakpoint
DO $$
BEGIN
    CREATE ROLE "wishbox_seats" NOLOGIN NOSUPERUSER NOBYPASSRLS;
EXCEPTION
    WHEN duplicate_object OR unique_violation THEN NULL;
END
$$;--> statement-breakpoint
-- The policies hold for the tables' owner too, short of a superuser.
ALTER TABLE "families" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "children" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "games" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "versions" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "version_blobs" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "version_traits" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "turns" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "turn_events" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "shares" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "deletion_requests" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "play_cards" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "friend_invites" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "blocks" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "friendships" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "friend_reports" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "sessions" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "session_seats" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
-- A family reaches the family and link tables only. reviews, look_reviews, reports and jobs have
-- no row-level security and belong to the server's jobs, and session_seats is read through the
-- view below. A new family table grants these rights in its own migration.
GRANT USAGE ON SCHEMA "public" TO "wishbox_family", "wishbox_seats";--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON "families", "children", "games", "versions",
    "version_blobs", "version_traits", "turns", "turn_events", "shares", "deletion_requests",
    "play_cards", "friend_invites", "blocks", "friendships", "friend_reports", "sessions"
    TO "wishbox_family";--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON "session_seats" TO "wishbox_seats";--> statement-breakpoint
GRANT EXECUTE ON FUNCTION "seated_sessions"(uuid), "seat_allowed"(uuid, uuid, uuid)
    TO "wishbox_family", "wishbox_seats";--> statement-breakpoint
-- live-play.md 3.3: a family sets only its own side's approval, a new friendship starts pending,
-- and an ended one stays as history. The server, which sets no app.family, isn't limited here.
CREATE FUNCTION "friendship_sides"() RETURNS trigger
    LANGUAGE plpgsql SET search_path = public
    AS $$
DECLARE
    me uuid := nullif(current_setting('app.family', true), '')::uuid;
BEGIN
    IF me IS NULL THEN
        RETURN NEW;
    END IF;
    IF TG_OP = 'INSERT' THEN
        IF NEW.state <> 'pending'
            OR (NEW.family_a <> me AND (NEW.approved_a_by, NEW.approved_a_at) IS DISTINCT FROM (NULL, NULL))
            OR (NEW.family_b <> me AND (NEW.approved_b_by, NEW.approved_b_at) IS DISTINCT FROM (NULL, NULL))
        THEN
            RAISE EXCEPTION 'a family starts a friendship pending, with its own approval only'
                USING ERRCODE = 'insufficient_privilege';
        END IF;
    ELSIF OLD.state = 'ended'
        OR (NEW.state = 'pending' AND OLD.state <> 'pending')
        OR (NEW.id, NEW.child_a, NEW.family_a, NEW.child_b, NEW.family_b, NEW.created_at)
            IS DISTINCT FROM (OLD.id, OLD.child_a, OLD.family_a, OLD.child_b, OLD.family_b, OLD.created_at)
        OR (OLD.family_a <> me AND (NEW.approved_a_by, NEW.approved_a_at) IS DISTINCT FROM (OLD.approved_a_by, OLD.approved_a_at))
        OR (OLD.family_b <> me AND (NEW.approved_b_by, NEW.approved_b_at) IS DISTINCT FROM (OLD.approved_b_by, OLD.approved_b_at))
    THEN
        RAISE EXCEPTION 'a family changes only its own side of a friendship that hasn''t ended'
            USING ERRCODE = 'insufficient_privilege';
    END IF;
    RETURN NEW;
END
$$;--> statement-breakpoint
CREATE TRIGGER "friendships_sides" BEFORE INSERT OR UPDATE ON "friendships"
    FOR EACH ROW EXECUTE FUNCTION "friendship_sides"();--> statement-breakpoint
-- live-play.md 3.2: a family reads every seat of its sessions, with family_id hidden on the seats
-- of other families. Row-level security can't hide a column, so families reach session_seats
-- only through this view, which the database's search_path finds before public.session_seats.
-- It runs with the rights of wishbox_seats, which owns no table, so the table's policies still
-- pick the rows for the family app.family names. Writes pass through to the table, where
-- family_id defaults to the current family.
CREATE SCHEMA "app";--> statement-breakpoint
CREATE VIEW "app"."session_seats" WITH (security_barrier = true) AS
SELECT
    session_id,
    seat,
    CASE WHEN family_id = nullif(current_setting('app.family', true), '')::uuid THEN family_id END
        AS family_id,
    child_id,
    friendship_id,
    result
FROM "public"."session_seats";--> statement-breakpoint
ALTER VIEW "app"."session_seats" OWNER TO "wishbox_seats";--> statement-breakpoint
GRANT USAGE ON SCHEMA "app" TO PUBLIC;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON "app"."session_seats" TO "wishbox_family";--> statement-breakpoint
DO $$
BEGIN
    EXECUTE format('ALTER DATABASE %I SET search_path = app, public', current_database());
END
$$;
