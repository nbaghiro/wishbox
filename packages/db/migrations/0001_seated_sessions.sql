-- The sessions a family is seated in, for the policies on sessions and session_seats (0002). It
-- runs as the schema's owner, so those policies don't read session_seats under themselves.
-- PL/pgSQL, because session_seats doesn't exist until the next migration.
CREATE FUNCTION "seated_sessions"(family uuid) RETURNS SETOF uuid
    LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
    AS $$
BEGIN
    RETURN QUERY SELECT session_id FROM session_seats WHERE family_id = family;
END
$$;
