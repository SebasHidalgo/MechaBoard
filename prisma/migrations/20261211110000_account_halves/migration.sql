-- An account is its Auth user and its profile together (docs/tenancy.md, "Accounts"): app.accounts links them.
DO $$
DECLARE
  lone integer;
BEGIN
  -- Prisma's shadow database has no auth schema; every database the app uses has.
  IF to_regclass('auth.users') IS NULL THEN
    RETURN;
  END IF;
  SELECT count(*) INTO lone FROM public.profiles p
  WHERE NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = p.id);
  IF lone > 0 THEN
    RAISE EXCEPTION 'account_halves: % profile(s) have no Auth user. Find them with docs/deploy.md''s orphan query (§5, "F2-C''s database changes"), clean them as it says, then mark this migration rolled back and deploy again; nothing was applied.', lone;
  END IF;
  -- Outside public: Prisma reads only public, and stops at a foreign key from there into auth (P4002).
  -- The foreign key locks auth.users against writes: never wait long for it while sign-ins queue behind.
  PERFORM set_config('lock_timeout', '5s', true);
  CREATE SCHEMA IF NOT EXISTS app;
  CREATE TABLE app.accounts (
    id uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE
  );
  INSERT INTO app.accounts (id) SELECT p.id FROM public.profiles p;
END
$$;
