-- Runs after every migration, idempotent, as one transaction (docs/tenancy.md, "The database's safety net").
BEGIN;

-- 0. Deploy forward only: where a newer version ran, this one stops first (bootstrap-versions.txt).
SELECT set_config('app.bootstrap_version', '20261203120000', true);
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

-- 1. RLS on every table in public, forced on each shop's table for its owner too, unless it bypasses RLS.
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

-- 2. The roles (docs/tenancy.md, "Contexts"); db:check-rls checks what Supabase's ALTER ROLE may not set.
DO $$
DECLARE
  r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['app_user', 'app_self', 'app_pilot', 'app_form', 'app_job', 'app_onboarding'] LOOP
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('CREATE ROLE %I NOLOGIN NOINHERIT', r);
    END IF;
    EXECUTE format('ALTER ROLE %I NOLOGIN NOINHERIT', r);
  END LOOP;
  -- Its password is set elsewhere: fixed locally, random on the hosted project (docs/deploy.md §5).
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'mechaboard_runtime') THEN
    CREATE ROLE mechaboard_runtime LOGIN NOINHERIT;
  END IF;
END
$$;
ALTER ROLE mechaboard_runtime LOGIN NOINHERIT;
GRANT app_user, app_self, app_pilot, app_form, app_job TO mechaboard_runtime WITH INHERIT FALSE, SET TRUE;
-- Only mechaboard_runtime switches to a context's role; the owner keeps its admin option, and app_onboarding.
DO $$
DECLARE
  r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['app_user', 'app_self', 'app_pilot', 'app_form', 'app_job'] LOOP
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

-- 3. The tenant context, through helpers in schema app; each pins search_path = '' (db:check-rls).
CREATE SCHEMA IF NOT EXISTS app;
REVOKE ALL ON SCHEMA app FROM PUBLIC;
CREATE OR REPLACE FUNCTION app.shop_id() RETURNS uuid
  LANGUAGE sql STABLE SET search_path = ''
  AS $$ SELECT nullif(current_setting('app.shop_id', true), '')::uuid $$;
CREATE OR REPLACE FUNCTION app.profile_id() RETURNS uuid
  LANGUAGE sql STABLE SET search_path = ''
  AS $$ SELECT nullif(current_setting('app.profile_id', true), '')::uuid $$;
-- The acting member's role in the current shop, read now; null outside a member's context.
CREATE OR REPLACE FUNCTION app.actor_role() RETURNS public.role
  LANGUAGE sql STABLE SET search_path = ''
  AS $$ SELECT m.role FROM public.memberships m
        WHERE m.shop_id = app.shop_id() AND m.profile_id = app.profile_id() $$;
-- Whether the context's person is a member of its shop, read now: past RLS, so memberships' own policy may ask.
CREATE OR REPLACE FUNCTION app.is_member() RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  AS $$ SELECT EXISTS (SELECT 1 FROM public.memberships m
                       WHERE m.shop_id = app.shop_id() AND m.profile_id = app.profile_id()) $$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA app FROM PUBLIC;
GRANT USAGE ON SCHEMA app TO app_user, app_self, app_pilot, app_form, app_job, app_onboarding;
GRANT EXECUTE ON FUNCTION app.shop_id(), app.profile_id() TO app_user;

-- 4. Every run starts from nothing; then only what withShop's code uses, by column (tests/db/grants.test.ts).
GRANT USAGE ON SCHEMA public TO app_user, app_self, app_pilot, app_form, app_job, app_onboarding;
REVOKE ALL ON ALL TABLES IN SCHEMA public
  FROM app_user, app_self, app_pilot, app_form, app_job, app_onboarding, mechaboard_runtime;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public
  FROM app_user, app_self, app_pilot, app_form, app_job, app_onboarding, mechaboard_runtime;
GRANT SELECT ON public.shops TO app_user;
GRANT UPDATE (name, canton, phone, updated_at) ON public.shops TO app_user;
-- Names and how a role reads; never a contact (phone, email): those go through app.member_contacts().
GRANT SELECT (id, name, role_form) ON public.profiles TO app_user;
GRANT SELECT, DELETE ON public.memberships TO app_user;
GRANT UPDATE (role, updated_at) ON public.memberships TO app_user;

-- 5. Policies: a row is reached only in its own shop's context, by one of its members; each (SELECT …) runs once a statement.
DROP POLICY IF EXISTS shops_tenant ON public.shops;
CREATE POLICY shops_tenant ON public.shops
  FOR ALL TO app_user
  USING (id = (SELECT app.shop_id()) AND (SELECT app.is_member()))
  WITH CHECK (id = (SELECT app.shop_id()) AND (SELECT app.is_member()));

DROP POLICY IF EXISTS memberships_tenant ON public.memberships;
CREATE POLICY memberships_tenant ON public.memberships
  FOR ALL TO app_user
  USING (shop_id = (SELECT app.shop_id()) AND (SELECT app.is_member()))
  WITH CHECK (shop_id = (SELECT app.shop_id()) AND (SELECT app.is_member()));

-- Profiles belong to people, not shops: a shop's members see each other (their names; section 4).
DROP POLICY IF EXISTS profiles_shop_members ON public.profiles;
CREATE POLICY profiles_shop_members ON public.profiles
  FOR SELECT TO app_user
  USING (
    id = (SELECT app.profile_id())
    OR ((SELECT app.is_member()) AND EXISTS (
      SELECT 1 FROM public.memberships m
      WHERE m.profile_id = profiles.id AND m.shop_id = (SELECT app.shop_id())
    ))
  );
-- app_user updates no profile (section 4): the profile page writes as the owner.
DROP POLICY IF EXISTS profiles_self_update ON public.profiles;

-- 6. Invitations and the trail: members create and revoke; the triggers write the rest (docs/tenancy.md).
GRANT SELECT ON public.invitations TO app_user;
-- No expiry, and created_at only because Prisma writes it: invitations_dates sets both.
GRANT INSERT (shop_id, role, email, token_hash, invited_by, created_at)
  ON public.invitations TO app_user;
GRANT UPDATE (revoked_at, revoked_by) ON public.invitations TO app_user;
GRANT SELECT ON public.invitation_emails TO app_user;
GRANT INSERT (shop_id, invitation_id, token_hash, status) ON public.invitation_emails TO app_user;
-- An email's answer (sent or failed) is its sender's, through app.record_invitation_email: no UPDATE.
GRANT SELECT ON public.membership_events TO app_user;

-- Only the roles that invite (owners and admins) see invitations and their email rows at all.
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

-- Each refusal below has its own SQLSTATE in class MB, which the app reads (docs/tenancy.md, "Refusal codes").

-- 7. The membership rules the database holds on its own, whatever the server does (docs/tenancy.md, "Roles").
CREATE OR REPLACE FUNCTION app.max_owned_shops() RETURNS int
  LANGUAGE sql IMMUTABLE SET search_path = '' AS $$ SELECT 3 $$;
-- INVITATION_EMAILS_PER_HOUR, the server's own (tests/db/invitation-rules.test.ts keeps them equal).
CREATE OR REPLACE FUNCTION app.invitation_emails_per_hour() RETURNS int
  LANGUAGE sql IMMUTABLE SET search_path = '' AS $$ SELECT 20 $$;
CREATE OR REPLACE FUNCTION app.rank(r public.role) RETURNS int
  LANGUAGE sql IMMUTABLE SET search_path = ''
  AS $$ SELECT CASE r WHEN 'owner' THEN 3 WHEN 'admin' THEN 2 ELSE 1 END $$;
CREATE OR REPLACE FUNCTION app.manages(actor public.role, target public.role) RETURNS boolean
  LANGUAGE sql IMMUTABLE SET search_path = ''
  AS $$ SELECT actor = 'owner' OR (actor = 'admin' AND target IN ('reception', 'mechanic')) $$;
-- app_user's one way to contacts: this shop's, by the actor's role (docs/tenancy.md, "Contact data").
CREATE OR REPLACE FUNCTION app.member_contacts()
  RETURNS TABLE (profile_id uuid, phone text, email text)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  AS $$ SELECT p.id, p.phone, p.email
        FROM public.memberships m JOIN public.profiles p ON p.id = m.profile_id
        WHERE m.shop_id = app.shop_id()
          AND (p.id = app.profile_id() OR app.actor_role() IN ('owner', 'admin')) $$;
-- The owned-shop limit, under the person's profile lock, for the person its row names only.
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

-- The guard's reads past RLS, as a member who just left still needs them; outside a trigger, false and no lock.
CREATE OR REPLACE FUNCTION app.hold_shop(shop uuid) RETURNS boolean
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
  AS $$
BEGIN
  IF pg_trigger_depth() = 0 THEN RETURN false; END IF;
  PERFORM 1 FROM public.shops s
  WHERE s.id = shop AND (app.shop_id() IS NULL OR s.id = app.shop_id()) FOR UPDATE;
  RETURN FOUND;
END
$$;
CREATE OR REPLACE FUNCTION app.has_owner(shop uuid) RETURNS boolean
  LANGUAGE sql SECURITY DEFINER SET search_path = ''
  AS $$ SELECT pg_trigger_depth() > 0
                AND EXISTS (SELECT 1 FROM public.memberships m
                            WHERE m.shop_id = shop AND m.role = 'owner'
                              AND (app.shop_id() IS NULL OR m.shop_id = app.shop_id())) $$;

-- As the caller: under app_user it applies the role rules; any other caller gets the invariants only.
CREATE OR REPLACE FUNCTION app.memberships_guard() RETURNS trigger
  LANGUAGE plpgsql SET search_path = ''
  AS $$
DECLARE
  shop uuid := COALESCE(NEW.shop_id, OLD.shop_id);
  own boolean := COALESCE(COALESCE(NEW.profile_id, OLD.profile_id) = app.profile_id(), false);
  acting public.role;
BEGIN
  -- One change at a time per shop, so two owners stepping down together cannot both pass; no shop: a cascade.
  IF NOT app.hold_shop(shop) THEN RETURN NULL; END IF;
  IF TG_OP = 'UPDATE' AND (NEW.shop_id <> OLD.shop_id OR NEW.profile_id <> OLD.profile_id) THEN
    RAISE EXCEPTION 'membership_immutable' USING ERRCODE = 'MB006';
  END IF;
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
     AND NOT app.has_owner(shop) THEN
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

-- A member creates or revokes an invitation for a role they manage, in their own name; nothing else.
CREATE OR REPLACE FUNCTION app.invitations_guard() RETURNS trigger
  LANGUAGE plpgsql SET search_path = ''
  AS $$
DECLARE
  acting public.role;
BEGIN
  -- Only the database supersedes, and only an invitation that already exists.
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
  -- Accepting once the database's clock says it expired (revoked and used ones are refused before).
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
    -- A member only revokes, in their own name.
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

-- An invitation's dates are the database's for every member's write; the owner's own writes keep theirs.
CREATE OR REPLACE FUNCTION app.invitations_dates() RETURNS trigger
  LANGUAGE plpgsql SET search_path = ''
  AS $$
BEGIN
  IF current_user <> 'app_user' THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.created_at := now();
    NEW.expires_at := now() + interval '7 days';
  ELSIF NEW.revoked_at IS NOT NULL AND OLD.revoked_at IS NULL THEN
    NEW.revoked_at := now();
  END IF;
  RETURN NEW;
END
$$;

-- One open invitation per address and shop: an expired one gives way to the new row.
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

-- A member never dates an email row: sent_at keeps its default, the database's clock.
DROP TRIGGER IF EXISTS invitation_emails_stamp ON public.invitation_emails;
DROP FUNCTION IF EXISTS app.invitation_emails_stamp();

-- An email row's sender is the member writing it; the owner's own writes keep theirs.
CREATE OR REPLACE FUNCTION app.invitation_emails_sender() RETURNS trigger
  LANGUAGE plpgsql SET search_path = ''
  AS $$
BEGIN
  IF current_user = 'app_user' THEN NEW.sent_by := app.profile_id(); END IF;
  RETURN NEW;
END
$$;

-- Only a member who may invite for its role writes an email row, for an open email invitation.
CREATE OR REPLACE FUNCTION app.invitation_emails_guard() RETURNS trigger
  LANGUAGE plpgsql SET search_path = ''
  AS $$
DECLARE
  inv record;
  acting public.role;
BEGIN
  IF current_user <> 'app_user' THEN RETURN NULL; END IF;
  SELECT i.role, i.email, i.accepted_at, i.revoked_at, i.expires_at INTO inv
  FROM public.invitations i WHERE i.id = NEW.invitation_id AND i.shop_id = NEW.shop_id;
  acting := app.actor_role();
  IF NOT FOUND OR inv.email IS NULL OR inv.accepted_at IS NOT NULL OR inv.revoked_at IS NOT NULL
     OR acting IS NULL OR NOT app.manages(acting, inv.role) THEN
    RAISE EXCEPTION 'role_not_allowed' USING ERRCODE = 'MB003';
  END IF;
  IF inv.expires_at <= now() THEN
    RAISE EXCEPTION 'invitation_unusable' USING ERRCODE = 'MB008';
  END IF;
  -- The hourly limit, under the shop's lock and counting this row: sent, or pending for under 5 minutes.
  PERFORM 1 FROM public.shops WHERE id = NEW.shop_id FOR UPDATE;
  IF (SELECT count(*) FROM public.invitation_emails e
      WHERE e.shop_id = NEW.shop_id AND e.sent_at > now() - interval '1 hour'
        AND (e.status = 'sent' OR (e.status = 'pending' AND e.sent_at >= now() - interval '5 minutes')))
     > app.invitation_emails_per_hour() THEN
    RAISE EXCEPTION 'invitation_email_limit' USING ERRCODE = 'MB013';
  END IF;
  RETURN NULL;
END
$$;

-- An email's answer, once, by its sender only, whatever their role is now (docs/tenancy.md, "Invitations").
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
CREATE OR REPLACE TRIGGER invitations_dates BEFORE INSERT OR UPDATE OF revoked_at ON public.invitations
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

-- Only owners and admins edit the shop's details in the app; each change goes in the trail.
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

-- 8. A person before any shop (as app_self): their own profile, memberships and those shops' names.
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

-- 9. The pilot form (as app_pilot): it saves a request the database dates, and reads none.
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
-- RATE_LIMIT.max, the server's own (tests/db/pilot-rules.test.ts keeps them equal).
CREATE OR REPLACE FUNCTION app.pilot_requests_per_hour() RETURNS int
  LANGUAGE sql IMMUTABLE SET search_path = '' AS $$ SELECT 5 $$;
-- As the caller, for the form's own writes: the consent's time is the database's, and an IP hash's hour has its limit.
CREATE OR REPLACE FUNCTION app.pilot_requests_guard() RETURNS trigger
  LANGUAGE plpgsql SET search_path = ''
  AS $$
BEGIN
  IF current_user <> 'app_pilot' THEN RETURN NEW; END IF;
  NEW.consent_at := now();
  -- The server's own lock on the hash, taken first, so the count below sees every request before it.
  PERFORM pg_advisory_xact_lock(hashtext(NEW.ip_hash));
  IF app.pilot_requests_since(NEW.ip_hash, now() - interval '1 hour') >= app.pilot_requests_per_hour() THEN
    RAISE EXCEPTION 'pilot_request_limit' USING ERRCODE = 'MB014';
  END IF;
  RETURN NEW;
END
$$;
CREATE OR REPLACE TRIGGER pilot_requests_guard BEFORE INSERT ON public.pilot_requests
  FOR EACH ROW EXECUTE FUNCTION app.pilot_requests_guard();

-- 10. Joining a shop: one function per job, owned by app_onboarding, run by app_self (docs/tenancy.md).
GRANT SELECT (id, name), INSERT (name, canton, phone, updated_at), UPDATE (updated_at)
  ON public.shops TO app_onboarding;
-- The role too: a cached generic plan checks every column the guard's statements name.
GRANT SELECT (shop_id, profile_id, role), INSERT (shop_id, profile_id, role, updated_at)
  ON public.memberships TO app_onboarding;
GRANT SELECT (id, shop_id, role, email, token_hash, expires_at, accepted_at, revoked_at),
  UPDATE (accepted_at, accepted_by) ON public.invitations TO app_onboarding;
GRANT SELECT (token_hash, status) ON public.invitation_emails TO app_onboarding;
GRANT SELECT (code) ON public.cantons TO app_onboarding;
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
DROP POLICY IF EXISTS cantons_onboarding_read ON public.cantons;
CREATE POLICY cantons_onboarding_read ON public.cantons
  FOR SELECT TO app_onboarding
  USING (true);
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

-- A new shop with the caller as owner; their profile is locked first, so two of their joins never deadlock.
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
  -- As newShopSchema, never stricter (one emoji is 2 of its units): a name, an official canton, a phone.
  IF shop_name IS NULL OR char_length(shop_name) NOT BETWEEN 1 AND 120
     OR shop_canton IS NULL OR NOT EXISTS (SELECT 1 FROM public.cantons c WHERE c.code = shop_canton)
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

-- What a link offers (shop, role, bound address), or why not: not_found, replaced, revoked, used, expired.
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

-- Joins the link's shop once: invitation, shop, then profile locked, the order every invitation path takes.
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
-- Up to 100 expired rows leave with each claim, as the owner: a backlog never stalls a claim.
CREATE OR REPLACE FUNCTION app.form_submissions_sweep() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
  AS $$
BEGIN
  DELETE FROM public.form_submissions WHERE key IN (
    SELECT f.key FROM public.form_submissions f WHERE f.expires_at <= now()
    ORDER BY f.expires_at LIMIT 100 FOR UPDATE SKIP LOCKED);
  RETURN NULL;
END
$$;
CREATE OR REPLACE TRIGGER form_submissions_sweep AFTER INSERT ON public.form_submissions
  FOR EACH STATEMENT EXECUTE FUNCTION app.form_submissions_sweep();

-- 12. Background jobs (as app_job, docs/tenancy.md): each names its kind, and reaches only that kind's rows.
CREATE OR REPLACE FUNCTION app.job_kind() RETURNS text
  LANGUAGE sql STABLE SET search_path = ''
  AS $$ SELECT nullif(current_setting('app.job_kind', true), '') $$;
-- The pilot requests' retention (/privacidad): 12 months past consent, unless the shop became a client.
GRANT SELECT (id, consent_at, client_since), DELETE ON public.pilot_requests TO app_job;
DROP POLICY IF EXISTS pilot_requests_expired_read ON public.pilot_requests;
CREATE POLICY pilot_requests_expired_read ON public.pilot_requests
  FOR SELECT TO app_job
  USING ((SELECT app.job_kind()) = 'pilot_retention'
         AND consent_at < now() - interval '12 months' AND client_since IS NULL);
DROP POLICY IF EXISTS pilot_requests_expired_delete ON public.pilot_requests;
CREATE POLICY pilot_requests_expired_delete ON public.pilot_requests
  FOR DELETE TO app_job
  USING ((SELECT app.job_kind()) = 'pilot_retention'
         AND consent_at < now() - interval '12 months' AND client_since IS NULL);

-- Owned by app_onboarding: handed over here, with CREATE on schema app for that moment only.
GRANT CREATE ON SCHEMA app TO app_onboarding;
ALTER FUNCTION app.create_shop(text, text, text) OWNER TO app_onboarding;
ALTER FUNCTION app.invitation_offer(text) OWNER TO app_onboarding;
ALTER FUNCTION app.accept_invitation(text, text) OWNER TO app_onboarding;
REVOKE CREATE ON SCHEMA app FROM app_onboarding;

-- Each role runs only the helpers its policies and guards use, and its own jobs; mechaboard_runtime none.
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA app
  FROM PUBLIC, app_user, app_self, app_pilot, app_form, app_job, app_onboarding, mechaboard_runtime;
GRANT EXECUTE ON FUNCTION app.shop_id(), app.profile_id(), app.rank(public.role),
  app.manages(public.role, public.role), app.actor_role(), app.is_member(), app.hold_shop(uuid),
  app.has_owner(uuid), app.invitation_emails_per_hour(), app.member_contacts(),
  app.record_invitation_email(uuid, public.invitation_email_status) TO app_user;
GRANT EXECUTE ON FUNCTION app.profile_id(), app.create_shop(text, text, text),
  app.invitation_offer(text), app.accept_invitation(text, text) TO app_self;
GRANT EXECUTE ON FUNCTION app.pilot_requests_since(text, timestamptz), app.pilot_requests_per_hour()
  TO app_pilot;
GRANT EXECUTE ON FUNCTION app.form_key() TO app_form;
GRANT EXECUTE ON FUNCTION app.job_kind() TO app_job;
-- Its own three too: replacing a function (the next bootstrap) runs its validator, which needs EXECUTE.
GRANT EXECUTE ON FUNCTION app.profile_id(), app.create_shop(text, text, text),
  app.invitation_offer(text), app.accept_invitation(text, text) TO app_onboarding;
-- The membership guard runs as whoever writes a membership, joining a shop too; Postgres wants both even for an insert.
GRANT EXECUTE ON FUNCTION app.hold_shop(uuid), app.has_owner(uuid) TO app_onboarding;

INSERT INTO app.bootstrap_runs (version) VALUES (current_setting('app.bootstrap_version'))
  ON CONFLICT (version) DO NOTHING;

COMMIT;
