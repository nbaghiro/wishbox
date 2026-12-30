-- The functions the policies on sessions and session_seats (0002) call. They run as the schema's
-- owner, so those policies don't read session_seats under themselves, and each answers only for
-- the family app.family names. PL/pgSQL, because the tables don't exist until the next migration.
-- Only the roles 0003 makes may run them.
CREATE FUNCTION "seated_sessions"(family uuid) RETURNS SETOF uuid
    LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
    AS $$
BEGIN
    RETURN QUERY SELECT session_id FROM session_seats
        WHERE family_id = family
          AND family = nullif(current_setting('app.family', true), '')::uuid;
END
$$;--> statement-breakpoint
REVOKE ALL ON FUNCTION "seated_sessions"(uuid) FROM PUBLIC;--> statement-breakpoint
-- Whether the current family may seat its child in a session: the session plays the family's own
-- game, the family already sits in it, or the seat names an active friendship of that child with
-- a child already seated (live-play.md 4.2).
CREATE FUNCTION "seat_allowed"(session uuid, child uuid, friendship uuid) RETURNS boolean
    LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
    AS $$
DECLARE
    me uuid := nullif(current_setting('app.family', true), '')::uuid;
BEGIN
    IF me IS NULL THEN
        RETURN false;
    END IF;
    RETURN EXISTS (
        SELECT 1 FROM sessions s JOIN versions v ON v.id = s.game_version_id
         WHERE s.id = session AND v.family_id = me
    ) OR EXISTS (
        SELECT 1 FROM session_seats WHERE session_id = session AND family_id = me
    ) OR EXISTS (
        SELECT 1 FROM friendships f JOIN session_seats s ON s.session_id = session
         WHERE f.id = friendship
           AND f.state = 'active'
           AND ((f.family_a = me AND f.child_a = child AND s.child_id = f.child_b)
             OR (f.family_b = me AND f.child_b = child AND s.child_id = f.child_a))
    );
END
$$;--> statement-breakpoint
REVOKE ALL ON FUNCTION "seat_allowed"(uuid, uuid, uuid) FROM PUBLIC;
