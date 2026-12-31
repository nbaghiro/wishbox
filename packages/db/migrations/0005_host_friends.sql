-- A friend seat names an active friendship with a child of the family whose game the session
-- plays, so a friend of a guest can't seat itself in another family's session (live-play.md 3.2
-- and 4.2). CREATE OR REPLACE keeps the owner and the grants of 0001 and 0003.
CREATE OR REPLACE FUNCTION "seat_allowed"(session uuid, child uuid, friendship uuid) RETURNS boolean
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
        SELECT 1 FROM friendships f
          JOIN sessions se ON se.id = session
          JOIN versions v ON v.id = se.game_version_id
          JOIN session_seats s ON s.session_id = session AND s.family_id = v.family_id
         WHERE f.id = friendship
           AND f.state = 'active'
           AND ((f.family_a = me AND f.child_a = child AND s.child_id = f.child_b)
             OR (f.family_b = me AND f.child_b = child AND s.child_id = f.child_a))
    );
END
$$;
