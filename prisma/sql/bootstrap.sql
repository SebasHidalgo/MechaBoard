-- Runs after every migration (pnpm db:migrate / db:deploy); idempotent. One transaction: a statement
-- that fails leaves nothing of the run applied, whatever runs the file.
BEGIN;

-- 0. Deploy forward only: this file's version (each is in bootstrap-versions.txt). Where a newer
-- bootstrap ran, this one stops before anything is applied: an older checkout would undo it.
SELECT set_config('app.bootstrap_version', '20261130090000', true);
CREATE SCHEMA IF NOT EXISTS app;
CREATE TABLE IF NOT EXISTS app.bootstrap_runs (
  version text PRIMARY KEY,
  ran_at timestamptz NOT NULL DEFAULT now()
);
DO $$
DECLARE
  newest text := (SELECT max(version) FROM app.bootstrap_runs);
BEGIN
  IF newest > current_setting('app.bootstrap_version') THEN
    RAISE EXCEPTION 'bootstrap: this database ran bootstrap %, and this file is %: an older checkout. Deploy from main, or from a branch made from it after that one; nothing was applied.',
      newest, current_setting('app.bootstrap_version');
  END IF;
END
$$;

-- 1. RLS on every table in public, including Prisma's _prisma_migrations.
-- Without policies, Supabase's anon and authenticated roles can read or write nothing through the public API.
-- A shop's table (one with shop_id) is also forced: RLS holds for its owner too, unless the owner
-- bypasses it (Supabase's postgres does: the deploy tools and the tests' setup keep working).
DO $$
DECLARE
  t record;
  blind text;
BEGIN
  -- Forced, a shop's table hides its rows from an owner that does not bypass RLS: stop before that.
  SELECT string_agg(format('%s (owner %s)', c.relname, r.rolname), ', ' ORDER BY c.relname) INTO blind
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'shop_id' AND NOT a.attisdropped
  JOIN pg_roles r ON r.oid = c.relowner
  WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND NOT (r.rolsuper OR r.rolbypassrls);
  IF blind IS NOT NULL THEN
    RAISE EXCEPTION 'bootstrap: % would read none of its own rows once RLS is forced: the owner does not bypass RLS. Give that role BYPASSRLS, or the table to one that has it, and run the bootstrap again; nothing was applied.', blind;
  END IF;
  FOR t IN
    SELECT c.relname
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND NOT c.relrowsecurity
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t.relname);
  END LOOP;
  FOR t IN
    SELECT c.relname
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'shop_id' AND NOT a.attisdropped
    WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND NOT c.relforcerowsecurity
  LOOP
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', t.relname);
  END LOOP;
END
$$;

-- 2. The roles (docs/tenancy.md, "Contexts"). The app logs in as mechaboard_runtime, which holds
-- nothing itself: it only switches (SET LOCAL ROLE, never inheriting) to its context's role: app_user
-- in a shop (withShop), app_self for a person before any shop (withSelf), app_pilot for the pilot
-- form. app_onboarding owns the functions that create a shop and accept an invitation: nobody logs in
-- as it, and only the owner switches to it, to hand it those functions. None logs in but
-- mechaboard_runtime, and none bypasses RLS.
-- CREATE ROLE defaults to NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE; Supabase's postgres may not
-- name those attributes in ALTER ROLE, so db:check-rls verifies them instead.
DO $$
DECLARE
  r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['app_user', 'app_self', 'app_pilot', 'app_form', 'app_onboarding'] LOOP
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('CREATE ROLE %I NOLOGIN NOINHERIT', r);
    END IF;
    EXECUTE format('ALTER ROLE %I NOLOGIN NOINHERIT', r);
  END LOOP;
  -- No password here: the local stack and the test database set a fixed local one
  -- (tools/db/runtime-role.mjs); the hosted deploy's --runtime-password a random one (docs/deploy.md §5).
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'mechaboard_runtime') THEN
    CREATE ROLE mechaboard_runtime LOGIN NOINHERIT;
  END IF;
END
$$;
ALTER ROLE mechaboard_runtime LOGIN NOINHERIT;
GRANT app_user, app_self, app_pilot, app_form TO mechaboard_runtime WITH INHERIT FALSE, SET TRUE;
-- The connecting owner switches to none of them: only mechaboard_runtime does (the owner kept that
-- switch until production logged in as mechaboard_runtime, R4's follow-up). It keeps the admin option
-- CREATE ROLE gave it, to grant them; a switch it still holds otherwise (a grant from another role)
-- stops the bootstrap here, applying nothing. It may switch to app_onboarding, and inherit it: only to
-- hand it its functions (section 10).
DO $$
DECLARE
  r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['app_user', 'app_self', 'app_pilot', 'app_form'] LOOP
    IF EXISTS (
      SELECT 1 FROM pg_auth_members m
      WHERE m.roleid = r::regrole AND m.member = current_user::regrole
        AND m.grantor = current_user::regrole
    ) THEN
      EXECUTE format('REVOKE %I FROM %I', r, current_user);
    END IF;
    IF NOT (SELECT rolsuper FROM pg_roles WHERE rolname = current_user)
       AND pg_has_role(current_user, r, 'SET') THEN
      RAISE EXCEPTION 'bootstrap: % can still switch to % (a grant from another role); only mechaboard_runtime may. Revoke it as that role and run the bootstrap again; nothing was applied.',
        current_user, r;
    END IF;
  END LOOP;
  EXECUTE format('GRANT app_onboarding TO %I WITH INHERIT TRUE, SET TRUE', current_user);
END
$$;

-- 3. The tenant context: transaction-local settings, read through helpers outside the API-exposed schema.
-- Every function here pins search_path = '' (db:check-rls fails otherwise): nothing can shadow what it uses.
CREATE SCHEMA IF NOT EXISTS app;
REVOKE ALL ON SCHEMA app FROM PUBLIC;
CREATE OR REPLACE FUNCTION app.shop_id() RETURNS uuid
  LANGUAGE sql STABLE SET search_path = ''
  AS $$ SELECT nullif(current_setting('app.shop_id', true), '')::uuid $$;
CREATE OR REPLACE FUNCTION app.profile_id() RETURNS uuid
  LANGUAGE sql STABLE SET search_path = ''
  AS $$ SELECT nullif(current_setting('app.profile_id', true), '')::uuid $$;
-- The acting member's role in the current shop, read now; null outside a member's context. Here, before
-- the policies that ask for it.
CREATE OR REPLACE FUNCTION app.actor_role() RETURNS public.role
  LANGUAGE sql STABLE SET search_path = ''
  AS $$ SELECT m.role FROM public.memberships m
        WHERE m.shop_id = app.shop_id() AND m.profile_id = app.profile_id() $$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA app FROM PUBLIC;
GRANT USAGE ON SCHEMA app TO app_user, app_self, app_pilot, app_form, app_onboarding;
GRANT EXECUTE ON FUNCTION app.shop_id(), app.profile_id() TO app_user;

-- 4. Only what the app's code uses inside withShop, column by column where it writes some (tests/db/grants.test.ts).
-- Revoking a table's privileges revokes its column grants too, so every run starts from nothing, for
-- every role: mechaboard_runtime holds none at all. Shops and memberships are created outside a
-- tenant context (app.create_shop, app.accept_invitation), and a person edits their profile there too
-- (app_self).
GRANT USAGE ON SCHEMA public TO app_user, app_self, app_pilot, app_form, app_onboarding;
REVOKE ALL ON ALL TABLES IN SCHEMA public
  FROM app_user, app_self, app_pilot, app_form, app_onboarding, mechaboard_runtime;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public
  FROM app_user, app_self, app_pilot, app_form, app_onboarding, mechaboard_runtime;
GRANT SELECT ON public.shops TO app_user;
GRANT UPDATE (name, canton, phone, updated_at) ON public.shops TO app_user;
-- Names and how a role reads; never a contact (phone, email): those go through app.member_contacts().
GRANT SELECT (id, name, role_form) ON public.profiles TO app_user;
GRANT SELECT, DELETE ON public.memberships TO app_user;
GRANT UPDATE (role, updated_at) ON public.memberships TO app_user;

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

-- Profiles belong to people, not shops: a shop sees its own members (their names; section 4).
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
-- app_user updates no profile (section 4): the profile page writes as the owner.
DROP POLICY IF EXISTS profiles_self_update ON public.profiles;

-- 6. Invitations and the audit trail. app_user never writes the trail: only the triggers below do.
-- It creates an invitation and revokes one; the acceptance, a resend's link and the superseding are
-- written as the owner. An email row starts with its shop, invitation and link; the database dates it.
GRANT SELECT ON public.invitations TO app_user;
-- No expiry: the column's default and invitations_dates set it. created_at stays only because Prisma
-- writes its own now() there; invitations_dates replaces it.
GRANT INSERT (shop_id, role, email, token_hash, invited_by, created_at)
  ON public.invitations TO app_user;
GRANT UPDATE (revoked_at, revoked_by) ON public.invitations TO app_user;
GRANT SELECT ON public.invitation_emails TO app_user;
GRANT INSERT (shop_id, invitation_id, token_hash, status) ON public.invitation_emails TO app_user;
-- An email's answer (sent or failed) is its sender's, through app.record_invitation_email: no UPDATE.
GRANT SELECT ON public.membership_events TO app_user;

-- An invitation names its invitee's address, and its email rows hold the link's hash: only the roles
-- that invite (owners and admins) see either at all; reception and mechanics, as at the server, none.
DROP POLICY IF EXISTS invitations_tenant ON public.invitations;
DROP POLICY IF EXISTS invitations_managers ON public.invitations;
CREATE POLICY invitations_managers ON public.invitations
  FOR ALL TO app_user
  USING (shop_id = (SELECT app.shop_id()) AND (SELECT app.actor_role()) IN ('owner', 'admin'))
  WITH CHECK (shop_id = (SELECT app.shop_id()) AND (SELECT app.actor_role()) IN ('owner', 'admin'));
DROP POLICY IF EXISTS invitation_emails_tenant ON public.invitation_emails;
DROP POLICY IF EXISTS invitation_emails_managers ON public.invitation_emails;
CREATE POLICY invitation_emails_managers ON public.invitation_emails
  FOR ALL TO app_user
  USING (shop_id = (SELECT app.shop_id()) AND (SELECT app.actor_role()) IN ('owner', 'admin'))
  WITH CHECK (shop_id = (SELECT app.shop_id()) AND (SELECT app.actor_role()) IN ('owner', 'admin'));

-- An address as the trail shows it: first letter, dots, domain. Never the address in full.
CREATE OR REPLACE FUNCTION app.mask_email(address text) RETURNS text
  LANGUAGE sql IMMUTABLE SET search_path = ''
  AS $$ SELECT CASE WHEN address IS NULL THEN NULL
                    ELSE regexp_replace(lower(address), '^(.)[^@]*(@.*)$', '\1•••\2') END $$;

-- Every refusal raised below has its own SQLSTATE in class MB (docs/tenancy.md, "Refusal codes");
-- the app reads the code, never the text, which stays as it was.

-- 7. The membership rules the database holds on its own (docs/tenancy.md, "Roles"), whatever the
-- server does: a shop keeps an owner, admins never touch owners or admins, nobody raises their own
-- role, the owned-shop limit. Same rules as src/server/db/permissions.ts.
CREATE OR REPLACE FUNCTION app.max_owned_shops() RETURNS int
  LANGUAGE sql IMMUTABLE SET search_path = '' AS $$ SELECT 3 $$;
CREATE OR REPLACE FUNCTION app.rank(r public.role) RETURNS int
  LANGUAGE sql IMMUTABLE SET search_path = ''
  AS $$ SELECT CASE r WHEN 'owner' THEN 3 WHEN 'admin' THEN 2 ELSE 1 END $$;
CREATE OR REPLACE FUNCTION app.manages(actor public.role, target public.role) RETURNS boolean
  LANGUAGE sql IMMUTABLE SET search_path = ''
  AS $$ SELECT actor = 'owner' OR (actor = 'admin' AND target IN ('reception', 'mechanic')) $$;
-- A colleague's phone and email reach only the owners and admins of a shop they share; a person
-- always reaches their own (#19). app_user reads no contact column (section 4): this is its one way,
-- as the owner, for the current shop and the acting member's role as the database knows it. It takes
-- no argument, so it answers for nothing but that context.
CREATE OR REPLACE FUNCTION app.member_contacts()
  RETURNS TABLE (profile_id uuid, phone text, email text)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  AS $$ SELECT p.id, p.phone, p.email
        FROM public.memberships m JOIN public.profiles p ON p.id = m.profile_id
        WHERE m.shop_id = app.shop_id()
          AND (p.id = app.profile_id() OR app.actor_role() IN ('owner', 'admin')) $$;
-- The owned-shop limit, on every membership made owner. A trigger, as the owner: it counts across
-- shops and locks the person's profile row first (two promotions at once cannot both pass), and only
-- for the person its row names; nothing can call it for anyone else.
CREATE OR REPLACE FUNCTION app.memberships_owner_limit() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
  AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.role = 'owner' THEN RETURN NULL; END IF;
  PERFORM 1 FROM public.profiles WHERE id = NEW.profile_id FOR UPDATE;
  IF (SELECT count(*) FROM public.memberships WHERE profile_id = NEW.profile_id AND role = 'owner')
     > app.max_owned_shops() THEN
    RAISE EXCEPTION 'owned_shop_limit' USING ERRCODE = 'MB004';
  END IF;
  RETURN NULL;
END
$$;

-- Runs as the caller: under app_user it sees the shop through RLS, and current_user tells it a
-- member is acting (app_onboarding, creating a shop or accepting, and the owner get only the invariants).
CREATE OR REPLACE FUNCTION app.memberships_guard() RETURNS trigger
  LANGUAGE plpgsql SET search_path = ''
  AS $$
DECLARE
  shop uuid := COALESCE(NEW.shop_id, OLD.shop_id);
  own boolean := COALESCE(COALESCE(NEW.profile_id, OLD.profile_id) = app.profile_id(), false);
  acting public.role;
BEGIN
  -- The shop itself is going (cascade): nothing to hold.
  IF NOT EXISTS (SELECT 1 FROM public.shops WHERE id = shop) THEN RETURN NULL; END IF;
  IF TG_OP = 'UPDATE' AND (NEW.shop_id <> OLD.shop_id OR NEW.profile_id <> OLD.profile_id) THEN
    RAISE EXCEPTION 'membership_immutable' USING ERRCODE = 'MB006';
  END IF;
  -- One shop's memberships change one at a time: two owners stepping down together cannot both pass.
  PERFORM 1 FROM public.shops WHERE id = shop FOR UPDATE;
  -- The role rules apply to every write a member makes, even one that changes nothing.
  IF current_user = 'app_user' THEN
    acting := CASE WHEN own AND TG_OP <> 'INSERT' THEN OLD.role ELSE app.actor_role() END;
    IF acting IS NULL THEN
      RAISE EXCEPTION 'role_not_allowed' USING ERRCODE = 'MB003';
    END IF;
    IF own AND TG_OP = 'UPDATE' AND app.rank(NEW.role) > app.rank(OLD.role) THEN
      RAISE EXCEPTION 'self_raise' USING ERRCODE = 'MB002';
    END IF;
    -- Leaving is everyone's right; everything else needs both roles managed.
    IF NOT (own AND TG_OP = 'DELETE') THEN
      IF (TG_OP <> 'INSERT' AND NOT app.manages(acting, OLD.role))
         OR (TG_OP <> 'DELETE' AND NOT app.manages(acting, NEW.role)) THEN
        RAISE EXCEPTION 'role_not_allowed' USING ERRCODE = 'MB003';
      END IF;
    END IF;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.role = OLD.role THEN RETURN NULL; END IF;
  IF TG_OP <> 'INSERT' AND OLD.role = 'owner' AND (TG_OP = 'DELETE' OR NEW.role <> 'owner')
     AND NOT EXISTS (SELECT 1 FROM public.memberships WHERE shop_id = shop AND role = 'owner') THEN
    RAISE EXCEPTION 'last_owner' USING ERRCODE = 'MB001';
  END IF;
  -- The owned-shop limit: memberships_owner_limit, after this guard and the log.
  RETURN NULL;
END
$$;

CREATE OR REPLACE FUNCTION app.memberships_log() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
  AS $$
DECLARE
  shop uuid := COALESCE(NEW.shop_id, OLD.shop_id);
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.shops WHERE id = shop) THEN RETURN NULL; END IF;
  IF TG_OP = 'UPDATE' AND NEW.role = OLD.role THEN RETURN NULL; END IF;
  INSERT INTO public.membership_events (shop_id, actor_id, subject_id, action, from_role, to_role)
  VALUES (
    shop,
    COALESCE(app.profile_id(), CASE WHEN TG_OP = 'INSERT' THEN NEW.profile_id END),
    COALESCE(NEW.profile_id, OLD.profile_id),
    CASE
      WHEN TG_OP = 'INSERT' THEN 'member.added'
      WHEN TG_OP = 'UPDATE' THEN 'member.role_changed'
      WHEN OLD.profile_id = app.profile_id() THEN 'member.left'
      ELSE 'member.removed'
    END,
    CASE WHEN TG_OP = 'INSERT' THEN NULL ELSE OLD.role END,
    CASE WHEN TG_OP = 'DELETE' THEN NULL ELSE NEW.role END);
  RETURN NULL;
END
$$;

-- Invitations: a member may create one for a role they manage, in their own name, and revoke one
-- for a role they manage; nothing else changes. Accepting (app.accept_invitation) happens once,
-- while the invitation is open.
CREATE OR REPLACE FUNCTION app.invitations_guard() RETURNS trigger
  LANGUAGE plpgsql SET search_path = ''
  AS $$
DECLARE
  acting public.role;
BEGIN
  -- Only the database supersedes, and only an invitation that already exists: one born superseded
  -- would sit outside the one-open-invitation index.
  IF TG_OP = 'INSERT' AND NEW.superseded_at IS NOT NULL THEN
    RAISE EXCEPTION 'invitation_immutable' USING ERRCODE = 'MB007';
  END IF;
  -- The token may change only as a resend: an open email invitation getting a fresh link.
  IF TG_OP = 'UPDATE' AND (
       NEW.shop_id <> OLD.shop_id OR NEW.role <> OLD.role
       OR NEW.email IS DISTINCT FROM OLD.email
       OR (NEW.token_hash <> OLD.token_hash
           AND NOT (OLD.email IS NOT NULL AND OLD.accepted_at IS NULL AND OLD.revoked_at IS NULL
                    AND NEW.revoked_at IS NULL AND NEW.accepted_at IS NULL))
       OR NEW.invited_by <> OLD.invited_by OR NEW.expires_at <> OLD.expires_at
       OR NEW.created_at <> OLD.created_at
       OR (OLD.accepted_at IS NOT NULL
           AND (NEW.accepted_at, NEW.accepted_by) IS DISTINCT FROM (OLD.accepted_at, OLD.accepted_by))
       OR (OLD.revoked_at IS NOT NULL
           AND (NEW.revoked_at, NEW.revoked_by) IS DISTINCT FROM (OLD.revoked_at, OLD.revoked_by))
       -- Superseded once, and only an expired invitation nobody used or revoked.
       OR (NEW.superseded_at IS DISTINCT FROM OLD.superseded_at
           AND NOT (OLD.superseded_at IS NULL AND OLD.accepted_at IS NULL AND OLD.revoked_at IS NULL
                    AND NEW.accepted_at IS NULL AND NEW.revoked_at IS NULL AND OLD.expires_at <= now()))) THEN
    RAISE EXCEPTION 'invitation_immutable' USING ERRCODE = 'MB007';
  END IF;
  -- Accepting once the database's clock says it expired. A revoked one, or one with no acceptor, is
  -- refused before this by the table's checks; a used one by the immutability above.
  IF TG_OP = 'UPDATE' AND NEW.accepted_at IS NOT NULL AND OLD.accepted_at IS NULL
     AND OLD.expires_at <= now() THEN
    RAISE EXCEPTION 'invitation_unusable' USING ERRCODE = 'MB008';
  END IF;
  IF current_user = 'app_user' THEN
    acting := app.actor_role();
    IF TG_OP = 'INSERT' THEN
      IF acting IS NULL OR NOT app.manages(acting, NEW.role)
         OR NEW.invited_by IS DISTINCT FROM app.profile_id() OR NEW.accepted_at IS NOT NULL THEN
        RAISE EXCEPTION 'role_not_allowed' USING ERRCODE = 'MB003';
      END IF;
    -- A member only revokes, in their own name (a resend's link is the owner's write, once its
    -- email is sent: invitation_emails_log).
    ELSIF NEW.accepted_at IS DISTINCT FROM OLD.accepted_at
          OR NEW.superseded_at IS DISTINCT FROM OLD.superseded_at
          OR acting IS NULL OR NOT app.manages(acting, OLD.role)
          OR NOT (NEW.revoked_at IS NOT NULL AND OLD.revoked_at IS NULL
                  AND NEW.revoked_by IS NOT DISTINCT FROM app.profile_id()
                  AND NEW.token_hash = OLD.token_hash) THEN
      RAISE EXCEPTION 'role_not_allowed' USING ERRCODE = 'MB003';
    END IF;
  END IF;
  RETURN NULL;
END
$$;

CREATE OR REPLACE FUNCTION app.invitations_log() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
  AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.membership_events (shop_id, actor_id, action, to_role, detail)
    VALUES (NEW.shop_id, COALESCE(app.profile_id(), NEW.invited_by), 'invitation.created', NEW.role,
            app.mask_email(NEW.email));
  ELSIF NEW.accepted_at IS NOT NULL AND OLD.accepted_at IS NULL THEN
    INSERT INTO public.membership_events (shop_id, actor_id, subject_id, action, to_role)
    VALUES (NEW.shop_id, NEW.accepted_by, NEW.accepted_by, 'invitation.accepted', NEW.role);
  ELSIF NEW.revoked_at IS NOT NULL AND OLD.revoked_at IS NULL THEN
    INSERT INTO public.membership_events (shop_id, actor_id, action, to_role)
    VALUES (NEW.shop_id, COALESCE(app.profile_id(), NEW.revoked_by), 'invitation.revoked', NEW.role);
  END IF;
  RETURN NULL;
END
$$;

-- An invitation's dates are the database's: when it was made, and its expiry 7 days later, whatever
-- a member's write says. (The owner connection's own writes keep theirs: tests and support.)
CREATE OR REPLACE FUNCTION app.invitations_dates() RETURNS trigger
  LANGUAGE plpgsql SET search_path = ''
  AS $$
BEGIN
  IF current_user = 'app_user' THEN
    NEW.created_at := now();
    NEW.expires_at := now() + interval '7 days';
  END IF;
  RETURN NEW;
END
$$;

-- One open invitation per address and shop: an expired one for the new row's address and shop gives
-- way to it. As the owner, since no member marks one by hand; a refused insert undoes it.
CREATE OR REPLACE FUNCTION app.invitations_supersede() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
  AS $$
BEGIN
  UPDATE public.invitations SET superseded_at = now()
  WHERE shop_id = NEW.shop_id AND email = NEW.email
    AND accepted_at IS NULL AND revoked_at IS NULL AND superseded_at IS NULL
    AND expires_at <= now();
  RETURN NEW;
END
$$;

-- The newest email sent takes the link (invitation_emails_log), so a member never dates one: app_user
-- has no INSERT on sent_at (section 6), which takes its default, the database's clock.
DROP TRIGGER IF EXISTS invitation_emails_stamp ON public.invitation_emails;
DROP FUNCTION IF EXISTS app.invitation_emails_stamp();

-- Who sent an email row: the member writing it, never a name the write gives (app_user holds no INSERT
-- on sent_by either). The owner connection's own writes keep theirs.
CREATE OR REPLACE FUNCTION app.invitation_emails_sender() RETURNS trigger
  LANGUAGE plpgsql SET search_path = ''
  AS $$
BEGIN
  IF current_user = 'app_user' THEN NEW.sent_by := app.profile_id(); END IF;
  RETURN NEW;
END
$$;

-- An email row's link becomes the invitation's once sent: only a member who may invite for its role
-- writes one, for an open email invitation. Its answer is app.record_invitation_email's.
CREATE OR REPLACE FUNCTION app.invitation_emails_guard() RETURNS trigger
  LANGUAGE plpgsql SET search_path = ''
  AS $$
DECLARE
  inv record;
  acting public.role;
BEGIN
  IF current_user <> 'app_user' THEN RETURN NULL; END IF;
  SELECT i.role, i.email, i.accepted_at, i.revoked_at INTO inv
  FROM public.invitations i WHERE i.id = NEW.invitation_id AND i.shop_id = NEW.shop_id;
  acting := app.actor_role();
  IF NOT FOUND OR inv.email IS NULL OR inv.accepted_at IS NOT NULL OR inv.revoked_at IS NOT NULL
     OR acting IS NULL OR NOT app.manages(acting, inv.role) THEN
    RAISE EXCEPTION 'role_not_allowed' USING ERRCODE = 'MB003';
  END IF;
  RETURN NULL;
END
$$;

-- An email's answer, sent or failed, once: only its sender records it (a row from before senders were
-- recorded, any member), in the request's own shop, whatever their role is now: app_user reads email
-- rows only as an owner or admin. As the owner, it reads back only whether it recorded the answer.
CREATE OR REPLACE FUNCTION app.record_invitation_email(email_id uuid, answer public.invitation_email_status)
  RETURNS boolean
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
  AS $$
DECLARE
  r record;
BEGIN
  IF answer IS NULL OR answer = 'pending' THEN
    RAISE EXCEPTION 'invitation_email_immutable: only pending becomes sent or failed'
      USING ERRCODE = 'MB010';
  END IF;
  SELECT e.sent_by, e.status INTO r FROM public.invitation_emails e
  WHERE e.id = email_id AND e.shop_id = app.shop_id() FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  IF r.sent_by IS NOT NULL AND r.sent_by IS DISTINCT FROM app.profile_id() THEN
    RAISE EXCEPTION 'role_not_allowed' USING ERRCODE = 'MB003';
  END IF;
  IF r.status <> 'pending' THEN RETURN false; END IF;
  UPDATE public.invitation_emails SET status = answer WHERE id = email_id;
  RETURN true;
END
$$;

CREATE OR REPLACE FUNCTION app.invitation_emails_log() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
  AS $$
BEGIN
  -- An email row's invitation is one of its own shop: the foreign key on (shop_id, invitation_id).
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'pending' THEN
      RAISE EXCEPTION 'invitation_email_immutable: an email starts pending'
        USING ERRCODE = 'MB010';
    END IF;
    RETURN NULL;
  END IF;
  -- A pending email becomes sent or failed, once; nothing else changes.
  IF OLD.status <> 'pending' OR NEW.status = 'pending'
     OR (NEW.shop_id, NEW.invitation_id, NEW.token_hash, NEW.sent_at)
        IS DISTINCT FROM (OLD.shop_id, OLD.invitation_id, OLD.token_hash, OLD.sent_at) THEN
    RAISE EXCEPTION 'invitation_email_immutable: only pending becomes sent or failed'
      USING ERRCODE = 'MB010';
  END IF;
  IF NEW.status = 'sent' THEN
    -- The invitation's row before the shop's (the trail's key), as every other path takes them.
    PERFORM 1 FROM public.invitations WHERE id = NEW.invitation_id FOR UPDATE;
    INSERT INTO public.membership_events (shop_id, actor_id, action, to_role, detail)
    SELECT NEW.shop_id, app.profile_id(), 'invitation.emailed', i.role, app.mask_email(i.email)
    FROM public.invitations i WHERE i.id = NEW.invitation_id;
    -- The link becomes this email's once it is out; an older email answering late never takes it back.
    UPDATE public.invitations i SET token_hash = NEW.token_hash
    WHERE i.id = NEW.invitation_id AND i.shop_id = NEW.shop_id AND NEW.token_hash IS NOT NULL
      AND i.token_hash IS DISTINCT FROM NEW.token_hash
      AND i.accepted_at IS NULL AND i.revoked_at IS NULL
      AND NOT EXISTS (
        SELECT 1 FROM public.invitation_emails e
        WHERE e.invitation_id = NEW.invitation_id AND e.id <> NEW.id AND e.status = 'sent'
          AND (e.sent_at, e.id) > (NEW.sent_at, NEW.id));
  END IF;
  RETURN NULL;
END
$$;

-- Triggers fire in name order: the guard before the log (a refused change logs nothing anyway).
CREATE OR REPLACE TRIGGER memberships_guard AFTER INSERT OR UPDATE OR DELETE ON public.memberships
  FOR EACH ROW EXECUTE FUNCTION app.memberships_guard();
CREATE OR REPLACE TRIGGER memberships_log AFTER INSERT OR UPDATE OR DELETE ON public.memberships
  FOR EACH ROW EXECUTE FUNCTION app.memberships_log();
CREATE OR REPLACE TRIGGER memberships_owner_limit AFTER INSERT OR UPDATE OF role ON public.memberships
  FOR EACH ROW WHEN (NEW.role = 'owner') EXECUTE FUNCTION app.memberships_owner_limit();
-- What the trigger above replaced: a function app_user could call for any person.
DROP FUNCTION IF EXISTS app.assert_owner_limit(uuid);
CREATE OR REPLACE TRIGGER invitations_guard AFTER INSERT OR UPDATE ON public.invitations
  FOR EACH ROW EXECUTE FUNCTION app.invitations_guard();
CREATE OR REPLACE TRIGGER invitations_dates BEFORE INSERT ON public.invitations
  FOR EACH ROW EXECUTE FUNCTION app.invitations_dates();
CREATE OR REPLACE TRIGGER invitations_supersede BEFORE INSERT ON public.invitations
  FOR EACH ROW WHEN (NEW.email IS NOT NULL) EXECUTE FUNCTION app.invitations_supersede();
CREATE OR REPLACE TRIGGER invitations_log AFTER INSERT OR UPDATE ON public.invitations
  FOR EACH ROW EXECUTE FUNCTION app.invitations_log();
CREATE OR REPLACE TRIGGER invitation_emails_sender BEFORE INSERT ON public.invitation_emails
  FOR EACH ROW EXECUTE FUNCTION app.invitation_emails_sender();
CREATE OR REPLACE TRIGGER invitation_emails_guard AFTER INSERT ON public.invitation_emails
  FOR EACH ROW EXECUTE FUNCTION app.invitation_emails_guard();
CREATE OR REPLACE TRIGGER invitation_emails_log AFTER INSERT OR UPDATE ON public.invitation_emails
  FOR EACH ROW EXECUTE FUNCTION app.invitation_emails_log();

-- The shop's details: only owners and admins edit them inside the app, and every change is in the
-- trail with the fields it touched (name, canton, phone).
CREATE OR REPLACE FUNCTION app.shops_guard() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
  AS $$
DECLARE
  changed text := concat_ws(',',
    CASE WHEN OLD.name IS DISTINCT FROM NEW.name THEN 'name' END,
    CASE WHEN OLD.canton IS DISTINCT FROM NEW.canton THEN 'canton' END,
    CASE WHEN OLD.phone IS DISTINCT FROM NEW.phone THEN 'phone' END);
BEGIN
  IF changed = '' THEN RETURN NULL; END IF;
  IF app.shop_id() IS NOT NULL AND app.actor_role() IS DISTINCT FROM 'owner'
     AND app.actor_role() IS DISTINCT FROM 'admin' THEN
    RAISE EXCEPTION 'shop_edit_not_allowed: only owners and admins edit the shop'
      USING ERRCODE = 'MB005';
  END IF;
  INSERT INTO public.membership_events (shop_id, actor_id, action, detail)
  VALUES (NEW.id, app.profile_id(), 'shop.updated', changed);
  RETURN NULL;
END
$$;
CREATE OR REPLACE TRIGGER shops_guard AFTER UPDATE ON public.shops
  FOR EACH ROW EXECUTE FUNCTION app.shops_guard();

-- Only owners read the trail; the policy asks the database for the acting member's role.
DROP POLICY IF EXISTS membership_events_owner ON public.membership_events;
CREATE POLICY membership_events_owner ON public.membership_events
  FOR SELECT TO app_user
  USING (shop_id = (SELECT app.shop_id()) AND (SELECT app.actor_role()) = 'owner');

-- 8. A person before any shop (withSelf, as app_self): their own profile, their own memberships and the
-- shops those name, keyed on app.profile_id; nobody else's, and nothing without a person.
GRANT SELECT (id, name, phone, role_form, email) ON public.profiles TO app_self;
GRANT INSERT (id, name, role_form, email) ON public.profiles TO app_self;
GRANT UPDATE (name, phone, role_form, email, updated_at) ON public.profiles TO app_self;
GRANT SELECT (shop_id, profile_id, role) ON public.memberships TO app_self;
GRANT SELECT (id, name) ON public.shops TO app_self;
DROP POLICY IF EXISTS profiles_own_read ON public.profiles;
CREATE POLICY profiles_own_read ON public.profiles
  FOR SELECT TO app_self
  USING (id = (SELECT app.profile_id()));
DROP POLICY IF EXISTS profiles_own_create ON public.profiles;
CREATE POLICY profiles_own_create ON public.profiles
  FOR INSERT TO app_self
  WITH CHECK (id = (SELECT app.profile_id()));
DROP POLICY IF EXISTS profiles_own_update ON public.profiles;
CREATE POLICY profiles_own_update ON public.profiles
  FOR UPDATE TO app_self
  USING (id = (SELECT app.profile_id()))
  WITH CHECK (id = (SELECT app.profile_id()));
DROP POLICY IF EXISTS memberships_own ON public.memberships;
CREATE POLICY memberships_own ON public.memberships
  FOR SELECT TO app_self
  USING (profile_id = (SELECT app.profile_id()));
DROP POLICY IF EXISTS shops_own ON public.shops;
CREATE POLICY shops_own ON public.shops
  FOR SELECT TO app_self
  USING (EXISTS (
    SELECT 1 FROM public.memberships m
    WHERE m.shop_id = shops.id AND m.profile_id = (SELECT app.profile_id())
  ));

-- 9. The pilot form (as app_pilot): it saves a request, which the database dates (no INSERT on
-- created_at, so none is backdated out of the quota), and asks how many one IP hash sent; it reads none.
GRANT INSERT (name, shop, whatsapp, mechanics, consent_at, privacy_version, ip_hash)
  ON public.pilot_requests TO app_pilot;
DROP POLICY IF EXISTS pilot_requests_save ON public.pilot_requests;
CREATE POLICY pilot_requests_save ON public.pilot_requests
  FOR INSERT TO app_pilot
  WITH CHECK (true);
-- The quota: a count of one IP hash's requests since a moment, and nothing else of them.
CREATE OR REPLACE FUNCTION app.pilot_requests_since(hash text, since timestamptz) RETURNS integer
  LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
  AS $$
BEGIN
  IF hash IS NULL OR since IS NULL OR length(hash) > 128 THEN
    RAISE EXCEPTION 'invalid_input' USING ERRCODE = 'MB012';
  END IF;
  RETURN (SELECT count(*)::int FROM public.pilot_requests p
          WHERE p.ip_hash = hash AND p.created_at >= since);
END
$$;

-- 10. A person joining a shop: creating one, and an invitation's offer and its acceptance. Each is one
-- SECURITY DEFINER function owned by app_onboarding (no login; only the owner switches to it, to hand
-- it these), the only way
-- to do its job: it pins its search_path, validates every input and reads the caller from
-- app.profile_id. Only app_self runs them. app_onboarding holds what their bodies, and the guards they
-- fire as the caller, use: it reads invitations by their link's hash, locks rows, and adds only the
-- caller to a shop. MB011: no person in the context; MB012: an input the app's own checks refuse first.
GRANT SELECT (id, name), INSERT (name, canton, phone, updated_at), UPDATE (updated_at)
  ON public.shops TO app_onboarding;
-- The role too: memberships_guard's last-owner check names it, and a cached generic plan checks every
-- column its statement names, even in a branch an insert never takes.
GRANT SELECT (shop_id, profile_id, role), INSERT (shop_id, profile_id, role, updated_at)
  ON public.memberships TO app_onboarding;
GRANT SELECT (id, shop_id, role, email, token_hash, expires_at, accepted_at, revoked_at),
  UPDATE (accepted_at, accepted_by) ON public.invitations TO app_onboarding;
GRANT SELECT (token_hash, status) ON public.invitation_emails TO app_onboarding;
-- The caller's profile row, to lock it (FOR UPDATE needs an UPDATE grant): never to change it.
GRANT SELECT (id), UPDATE (updated_at) ON public.profiles TO app_onboarding;
DROP POLICY IF EXISTS profiles_onboarding_own ON public.profiles;
CREATE POLICY profiles_onboarding_own ON public.profiles
  FOR SELECT TO app_onboarding
  USING (id = (SELECT app.profile_id()));
DROP POLICY IF EXISTS profiles_onboarding_lock ON public.profiles;
CREATE POLICY profiles_onboarding_lock ON public.profiles
  FOR UPDATE TO app_onboarding
  USING (id = (SELECT app.profile_id()))
  WITH CHECK (false);
DROP POLICY IF EXISTS shops_onboarding_read ON public.shops;
CREATE POLICY shops_onboarding_read ON public.shops
  FOR SELECT TO app_onboarding
  USING (true);
DROP POLICY IF EXISTS shops_onboarding_create ON public.shops;
CREATE POLICY shops_onboarding_create ON public.shops
  FOR INSERT TO app_onboarding
  WITH CHECK (true);
-- A row lock (FOR UPDATE, as the guards take it), never a change: no new row passes the check.
DROP POLICY IF EXISTS shops_onboarding_lock ON public.shops;
CREATE POLICY shops_onboarding_lock ON public.shops
  FOR UPDATE TO app_onboarding
  USING (true)
  WITH CHECK (false);
DROP POLICY IF EXISTS memberships_onboarding_own ON public.memberships;
CREATE POLICY memberships_onboarding_own ON public.memberships
  FOR SELECT TO app_onboarding
  USING (profile_id = (SELECT app.profile_id()));
DROP POLICY IF EXISTS memberships_onboarding_join ON public.memberships;
CREATE POLICY memberships_onboarding_join ON public.memberships
  FOR INSERT TO app_onboarding
  WITH CHECK (profile_id = (SELECT app.profile_id()));
DROP POLICY IF EXISTS invitations_onboarding_read ON public.invitations;
CREATE POLICY invitations_onboarding_read ON public.invitations
  FOR SELECT TO app_onboarding
  USING (true);
DROP POLICY IF EXISTS invitations_onboarding_accept ON public.invitations;
CREATE POLICY invitations_onboarding_accept ON public.invitations
  FOR UPDATE TO app_onboarding
  USING (true)
  WITH CHECK (accepted_by = (SELECT app.profile_id()));
DROP POLICY IF EXISTS invitation_emails_onboarding_read ON public.invitation_emails;
CREATE POLICY invitation_emails_onboarding_read ON public.invitation_emails
  FOR SELECT TO app_onboarding
  USING (true);

-- A new shop, with the caller as its owner; the owned-shop limit is memberships_owner_limit's. The
-- caller's profile row is locked first: the membership's foreign key shares it and the limit's trigger
-- then locks it, so two of the person's joins at once would otherwise deadlock.
CREATE OR REPLACE FUNCTION app.create_shop(shop_name text, shop_canton text, shop_phone text)
  RETURNS uuid
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
  AS $$
DECLARE
  me uuid := app.profile_id();
  made uuid;
BEGIN
  IF me IS NULL THEN
    RAISE EXCEPTION 'no_person' USING ERRCODE = 'MB011';
  END IF;
  shop_name := btrim(shop_name, E' \t\r\n');
  -- No looser than newShopSchema (2 to 120 UTF-16 units: one emoji passes it), a canton's code, a
  -- Costa Rican phone (0000-0000): never refusing what the app accepts.
  IF shop_name IS NULL OR char_length(shop_name) NOT BETWEEN 1 AND 120
     OR shop_canton IS NULL OR shop_canton !~ '^[1-7][0-9]{2}$'
     OR shop_phone IS NULL OR shop_phone !~ '^[2-8][0-9]{3}-[0-9]{4}$' THEN
    RAISE EXCEPTION 'invalid_input' USING ERRCODE = 'MB012';
  END IF;
  PERFORM 1 FROM public.profiles p WHERE p.id = me FOR UPDATE;
  INSERT INTO public.shops (name, canton, phone, updated_at)
  VALUES (shop_name, shop_canton, shop_phone, now())
  RETURNING id INTO made;
  INSERT INTO public.memberships (shop_id, profile_id, role, updated_at)
  VALUES (made, me, 'owner', now());
  RETURN made;
END
$$;

-- What a link offers before the person decides (the shop, the role, the address it is bound to), or
-- why it offers nothing: not_found, replaced (a resend's sent email carried a newer one), revoked,
-- used or expired, by the database's clock.
CREATE OR REPLACE FUNCTION app.invitation_offer(link_hash text)
  RETURNS TABLE (problem text, shop uuid, shop_name text, invited_role public.role, invitee_email text)
  LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
  AS $$
DECLARE
  i record;
BEGIN
  IF app.profile_id() IS NULL THEN
    RAISE EXCEPTION 'no_person' USING ERRCODE = 'MB011';
  END IF;
  IF link_hash IS NULL OR link_hash !~ '^[0-9a-f]{64}$' THEN
    problem := 'not_found';
    RETURN NEXT;
    RETURN;
  END IF;
  SELECT inv.shop_id, s.name, inv.role, inv.email, inv.expires_at, inv.accepted_at, inv.revoked_at
    INTO i
  FROM public.invitations inv JOIN public.shops s ON s.id = inv.shop_id
  WHERE inv.token_hash = link_hash;
  IF NOT FOUND THEN
    problem := CASE WHEN EXISTS (
        SELECT 1 FROM public.invitation_emails e WHERE e.token_hash = link_hash AND e.status = 'sent'
      ) THEN 'replaced' ELSE 'not_found' END;
  ELSIF i.revoked_at IS NOT NULL THEN problem := 'revoked';
  ELSIF i.accepted_at IS NOT NULL THEN problem := 'used';
  ELSIF i.expires_at <= now() THEN problem := 'expired';
  ELSE
    shop := i.shop_id;
    shop_name := i.name;
    invited_role := i.role;
    invitee_email := i.email;
  END IF;
  RETURN NEXT;
END
$$;

-- The caller joins the link's shop with its role, once: the invitation's row is locked first (a link
-- used twice at once is used once), then the shop's, the order every invitation path follows, then
-- the caller's profile (as in create_shop: no deadlock between two of their joins). An email
-- invitation only for an account signed in with its address. The trigger holds the owned-shop limit
-- and writes the trail. Its problems as invitation_offer's, plus wrong_account and already_member.
CREATE OR REPLACE FUNCTION app.accept_invitation(link_hash text, account_email text)
  RETURNS TABLE (problem text, shop uuid)
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
  AS $$
DECLARE
  me uuid := app.profile_id();
  i record;
BEGIN
  IF me IS NULL THEN
    RAISE EXCEPTION 'no_person' USING ERRCODE = 'MB011';
  END IF;
  IF link_hash IS NULL OR link_hash !~ '^[0-9a-f]{64}$' THEN
    problem := 'not_found';
    RETURN NEXT;
    RETURN;
  END IF;
  SELECT inv.id, inv.shop_id, inv.role, inv.email, inv.expires_at, inv.accepted_at, inv.revoked_at
    INTO i
  FROM public.invitations inv
  WHERE inv.token_hash = link_hash
  FOR UPDATE;
  IF NOT FOUND THEN
    problem := CASE WHEN EXISTS (
        SELECT 1 FROM public.invitation_emails e WHERE e.token_hash = link_hash AND e.status = 'sent'
      ) THEN 'replaced' ELSE 'not_found' END;
  ELSIF i.revoked_at IS NOT NULL THEN problem := 'revoked';
  ELSIF i.accepted_at IS NOT NULL THEN problem := 'used';
  ELSIF i.expires_at <= now() THEN problem := 'expired';
  ELSIF i.email IS NOT NULL
        AND i.email IS DISTINCT FROM lower(btrim(account_email, E' \t\r\n')) THEN
    problem := 'wrong_account';
  ELSIF EXISTS (
      SELECT 1 FROM public.memberships m WHERE m.shop_id = i.shop_id AND m.profile_id = me
    ) THEN
    problem := 'already_member';
  ELSE
    PERFORM 1 FROM public.shops s WHERE s.id = i.shop_id FOR UPDATE;
    PERFORM 1 FROM public.profiles p WHERE p.id = me FOR UPDATE;
    UPDATE public.invitations SET accepted_at = now(), accepted_by = me WHERE id = i.id;
    INSERT INTO public.memberships (shop_id, profile_id, role, updated_at)
    VALUES (i.shop_id, me, i.role, now());
    shop := i.shop_id;
  END IF;
  RETURN NEXT;
END
$$;

-- 11. One-time form tokens (as app_form, docs/forms.md): the one row whose key app.form_key names.
CREATE OR REPLACE FUNCTION app.form_key() RETURNS text
  LANGUAGE sql STABLE SET search_path = ''
  AS $$ SELECT nullif(current_setting('app.form_key', true), '') $$;
GRANT SELECT (key, answer, expires_at), INSERT (key), UPDATE (answer), DELETE
  ON public.form_submissions TO app_form;
DROP POLICY IF EXISTS form_submissions_own ON public.form_submissions;
CREATE POLICY form_submissions_own ON public.form_submissions
  FOR ALL TO app_form
  USING (key = (SELECT app.form_key()))
  WITH CHECK (key = (SELECT app.form_key()));
-- Expired rows leave with every claim, as the owner: app_form reaches no row but its own.
CREATE OR REPLACE FUNCTION app.form_submissions_sweep() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
  AS $$
BEGIN
  DELETE FROM public.form_submissions WHERE expires_at <= now();
  RETURN NULL;
END
$$;
CREATE OR REPLACE TRIGGER form_submissions_sweep AFTER INSERT ON public.form_submissions
  FOR EACH STATEMENT EXECUTE FUNCTION app.form_submissions_sweep();

-- Owned by app_onboarding: handed over here, with CREATE on schema app for that moment only.
GRANT CREATE ON SCHEMA app TO app_onboarding;
ALTER FUNCTION app.create_shop(text, text, text) OWNER TO app_onboarding;
ALTER FUNCTION app.invitation_offer(text) OWNER TO app_onboarding;
ALTER FUNCTION app.accept_invitation(text, text) OWNER TO app_onboarding;
REVOKE CREATE ON SCHEMA app FROM app_onboarding;

-- Trigger functions run without a privilege check; each role gets only the helpers its policies and
-- the guards it runs (as the caller) use, and its own jobs. The SECURITY DEFINER ones call theirs as
-- their owner. mechaboard_runtime runs none of them itself.
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA app
  FROM PUBLIC, app_user, app_self, app_pilot, app_form, app_onboarding, mechaboard_runtime;
GRANT EXECUTE ON FUNCTION app.shop_id(), app.profile_id(), app.rank(public.role),
  app.manages(public.role, public.role), app.actor_role(), app.member_contacts(),
  app.record_invitation_email(uuid, public.invitation_email_status) TO app_user;
GRANT EXECUTE ON FUNCTION app.profile_id(), app.create_shop(text, text, text),
  app.invitation_offer(text), app.accept_invitation(text, text) TO app_self;
GRANT EXECUTE ON FUNCTION app.pilot_requests_since(text, timestamptz) TO app_pilot;
GRANT EXECUTE ON FUNCTION app.form_key() TO app_form;
-- Its own three too: replacing a function (the next bootstrap) runs its validator, which needs EXECUTE.
GRANT EXECUTE ON FUNCTION app.profile_id(), app.create_shop(text, text, text),
  app.invitation_offer(text), app.accept_invitation(text, text) TO app_onboarding;

INSERT INTO app.bootstrap_runs (version) VALUES (current_setting('app.bootstrap_version'))
  ON CONFLICT (version) DO NOTHING;

COMMIT;
