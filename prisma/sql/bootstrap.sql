-- Runs after every migration (pnpm db:migrate / db:deploy); idempotent.

-- 1. RLS on every table in public, including Prisma's _prisma_migrations.
-- Without policies, Supabase's anon and authenticated roles can read or write nothing through the public API.
DO $$
DECLARE
  t record;
BEGIN
  FOR t IN
    SELECT c.relname
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND NOT c.relrowsecurity
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t.relname);
  END LOOP;
END
$$;

-- 2. app_user: the role every shop-scoped query runs as (SET LOCAL ROLE inside withShop).
-- No login, no BYPASSRLS, so RLS applies even though Prisma connects as the table owner.
-- CREATE ROLE defaults to NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE; Supabase's postgres may not name
-- those attributes in ALTER ROLE, so db:check-rls verifies them instead.
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'app_user') THEN
    CREATE ROLE app_user NOLOGIN NOINHERIT;
  END IF;
END
$$;
ALTER ROLE app_user NOLOGIN NOINHERIT;
-- The connecting role may switch to app_user, but never inherits its privileges.
DO $$
BEGIN
  EXECUTE format('GRANT app_user TO %I WITH INHERIT FALSE, SET TRUE', current_user);
END
$$;

-- 3. The tenant context: transaction-local settings, read through helpers outside the API-exposed schema.
CREATE SCHEMA IF NOT EXISTS app;
REVOKE ALL ON SCHEMA app FROM PUBLIC;
CREATE OR REPLACE FUNCTION app.shop_id() RETURNS uuid
  LANGUAGE sql STABLE
  AS $$ SELECT nullif(current_setting('app.shop_id', true), '')::uuid $$;
CREATE OR REPLACE FUNCTION app.profile_id() RETURNS uuid
  LANGUAGE sql STABLE
  AS $$ SELECT nullif(current_setting('app.profile_id', true), '')::uuid $$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA app FROM PUBLIC;
GRANT USAGE ON SCHEMA app TO app_user;
GRANT EXECUTE ON FUNCTION app.shop_id(), app.profile_id() TO app_user;

-- 4. Only what the app needs. Shops and profiles are created outside a tenant context (onboarding, F1-B).
GRANT USAGE ON SCHEMA public TO app_user;
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM app_user;
GRANT SELECT, UPDATE ON public.shops TO app_user;
GRANT SELECT, UPDATE ON public.profiles TO app_user;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.memberships TO app_user;

-- 5. Policies: a row is visible and writable only inside its own shop's context.
-- (select app.shop_id()) is evaluated once per statement, not per row.
DROP POLICY IF EXISTS shops_tenant ON public.shops;
CREATE POLICY shops_tenant ON public.shops
  FOR ALL TO app_user
  USING (id = (SELECT app.shop_id()))
  WITH CHECK (id = (SELECT app.shop_id()));

DROP POLICY IF EXISTS memberships_tenant ON public.memberships;
CREATE POLICY memberships_tenant ON public.memberships
  FOR ALL TO app_user
  USING (shop_id = (SELECT app.shop_id()))
  WITH CHECK (shop_id = (SELECT app.shop_id()));

-- Profiles belong to people, not shops: a shop sees its own members; a person edits only themself.
DROP POLICY IF EXISTS profiles_shop_members ON public.profiles;
CREATE POLICY profiles_shop_members ON public.profiles
  FOR SELECT TO app_user
  USING (
    id = (SELECT app.profile_id())
    OR EXISTS (
      SELECT 1 FROM public.memberships m
      WHERE m.profile_id = profiles.id AND m.shop_id = (SELECT app.shop_id())
    )
  );
DROP POLICY IF EXISTS profiles_self_update ON public.profiles;
CREATE POLICY profiles_self_update ON public.profiles
  FOR UPDATE TO app_user
  USING (id = (SELECT app.profile_id()))
  WITH CHECK (id = (SELECT app.profile_id()));
