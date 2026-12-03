-- A plain Postgres lacks the roles Supabase creates; run as superuser before anything else.
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'anon') THEN
    CREATE ROLE anon NOLOGIN NOINHERIT;
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'authenticated') THEN
    CREATE ROLE authenticated NOLOGIN NOINHERIT;
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'supabase_auth_admin') THEN
    CREATE ROLE supabase_auth_admin NOLOGIN NOINHERIT;
  END IF;
  -- Mirrors Supabase's postgres role: not a superuser, but CREATEROLE, CREATEDB and BYPASSRLS.
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'postgres_supabase') THEN
    CREATE ROLE postgres_supabase LOGIN PASSWORD 'postgres'
      NOSUPERUSER CREATEROLE CREATEDB BYPASSRLS;
  END IF;
END
$$;
-- On Supabase, postgres may switch to the API roles.
GRANT anon, authenticated TO postgres_supabase;
