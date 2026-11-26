-- Backfill: profiles created before profiles.email existed take their account's address from
-- Supabase Auth, lower case. The plain-Postgres test database has no auth schema: nothing to fill.
DO $$
BEGIN
  IF to_regclass('auth.users') IS NOT NULL THEN
    EXECUTE $fill$
      UPDATE public.profiles p SET email = lower(trim(u.email))
      FROM auth.users u
      WHERE u.id = p.id AND u.email IS NOT NULL
        AND p.email IS DISTINCT FROM lower(trim(u.email))
    $fill$;
  END IF;
END
$$;
