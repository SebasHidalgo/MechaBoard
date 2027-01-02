-- Runs after every migration, idempotent, as one transaction (docs/tenancy.md, "The database's safety net").
BEGIN;

-- 0. Deploy forward only: where a newer version ran, this one stops first (bootstrap-versions.txt).
SELECT set_config('app.bootstrap_version', '20270110231000', true);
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
  FOREACH r IN ARRAY ARRAY['app_user', 'app_self', 'app_pilot', 'app_form', 'app_job', 'app_operator', 'app_guest', 'app_catalog', 'app_onboarding'] LOOP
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
GRANT app_user, app_self, app_pilot, app_form, app_job, app_operator, app_guest, app_catalog TO mechaboard_runtime
  WITH INHERIT FALSE, SET TRUE;
-- Only mechaboard_runtime switches to a context's role; the owner keeps its admin option, and app_onboarding.
DO $$
DECLARE
  r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['app_user', 'app_self', 'app_pilot', 'app_form', 'app_job', 'app_operator', 'app_guest', 'app_catalog'] LOOP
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
-- The session's assurance level (aal1, aal2), passed in by the server as it passes the person.
CREATE OR REPLACE FUNCTION app.aal() RETURNS text
  LANGUAGE sql STABLE SET search_path = ''
  AS $$ SELECT nullif(current_setting('app.aal', true), '') $$;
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
GRANT USAGE ON SCHEMA app
  TO app_user, app_self, app_pilot, app_form, app_job, app_operator, app_guest, app_onboarding;
GRANT EXECUTE ON FUNCTION app.shop_id(), app.profile_id() TO app_user;

-- 4. Every run starts from nothing; then only what withShop's code uses, by column (tests/db/grants.test.ts).
GRANT USAGE ON SCHEMA public
  TO app_user, app_self, app_pilot, app_form, app_job, app_operator, app_guest, app_catalog, app_onboarding;
REVOKE ALL ON ALL TABLES IN SCHEMA public
  FROM app_user, app_self, app_pilot, app_form, app_job, app_operator, app_guest, app_catalog, app_onboarding,
    mechaboard_runtime;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public
  FROM app_user, app_self, app_pilot, app_form, app_job, app_operator, app_guest, app_catalog, app_onboarding,
    mechaboard_runtime;
GRANT SELECT ON public.shops TO app_user;
GRANT UPDATE (name, canton, phone, landline_whatsapp, revision, updated_at) ON public.shops TO app_user;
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

-- INVITATION_EMAILS_PER_HOUR, the server's own (tests/db/invitation-rules.test.ts keeps them equal).
CREATE OR REPLACE FUNCTION app.invitation_emails_per_hour() RETURNS int
  LANGUAGE sql IMMUTABLE SET search_path = '' AS $$ SELECT 20 $$;
-- INVITATIONS_OPEN_PER_SHOP and INVITATIONS_PER_HOUR, the server's own (tests/db/invitation-limits.test.ts).
CREATE OR REPLACE FUNCTION app.invitations_open_per_shop() RETURNS int
  LANGUAGE sql IMMUTABLE SET search_path = '' AS $$ SELECT 30 $$;
CREATE OR REPLACE FUNCTION app.invitations_per_hour() RETURNS int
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
-- No limit on how many shops one person owns: each new shop needs Guillermo's invitation (F1-K).
DROP TRIGGER IF EXISTS memberships_owner_limit ON public.memberships;
DROP FUNCTION IF EXISTS app.memberships_owner_limit();
DROP FUNCTION IF EXISTS app.max_owned_shops();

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
  INSERT INTO public.membership_events (shop_id, actor_id, subject_id, action, from_role, to_role, detail)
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
    CASE WHEN TG_OP = 'DELETE' THEN NULL ELSE NEW.role END,
    -- How many open orders were left without a mechanic (docs/f3.md, R25): app.memberships_orders wrote each one's line in this transaction.
    CASE WHEN TG_OP = 'DELETE' THEN nullif((
      SELECT count(*) FROM public.work_order_events e
      WHERE e.shop_id = shop AND e.action = 'mechanic_left' AND e.from_mechanic_id = OLD.profile_id AND e.created_at = now()), 0)::text END);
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
      -- So many new an hour and so many open per shop, under the shop's lock as the server counts them.
      PERFORM app.hold_shop(NEW.shop_id);
      IF (SELECT count(*) FROM public.invitations i
          WHERE i.shop_id = NEW.shop_id AND i.created_at > now() - interval '1 hour') > app.invitations_per_hour() THEN
        RAISE EXCEPTION 'invitation_hourly_limit' USING ERRCODE = 'MB023';
      END IF;
      IF (SELECT count(*) FROM public.invitations i
          WHERE i.shop_id = NEW.shop_id AND i.accepted_at IS NULL AND i.revoked_at IS NULL
            AND i.superseded_at IS NULL AND i.expires_at > now()) > app.invitations_open_per_shop() THEN
        RAISE EXCEPTION 'invitation_open_limit' USING ERRCODE = 'MB022';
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
    -- The link is this email's from now (N3): what the email carries works, whatever becomes of its marks.
    UPDATE public.invitations i SET token_hash = NEW.token_hash
    WHERE i.id = NEW.invitation_id AND i.shop_id = NEW.shop_id AND NEW.token_hash IS NOT NULL
      AND i.token_hash IS DISTINCT FROM NEW.token_hash
      AND i.accepted_at IS NULL AND i.revoked_at IS NULL;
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
  ELSIF NEW.status = 'failed' THEN
    -- Never went out: the link goes back to the newest email that may have, if this one still held it.
    UPDATE public.invitations i SET token_hash = e.token_hash
    FROM (SELECT e.token_hash FROM public.invitation_emails e
          WHERE e.invitation_id = NEW.invitation_id AND e.id <> NEW.id AND e.status <> 'failed'
          ORDER BY e.sent_at DESC, e.id DESC LIMIT 1) e
    WHERE i.id = NEW.invitation_id AND i.shop_id = NEW.shop_id AND i.token_hash = NEW.token_hash
      AND i.accepted_at IS NULL AND i.revoked_at IS NULL;
  END IF;
  RETURN NULL;
END
$$;

-- Triggers fire in name order: the guard before the log (a refused change logs nothing anyway).
CREATE OR REPLACE TRIGGER memberships_guard AFTER INSERT OR UPDATE OR DELETE ON public.memberships
  FOR EACH ROW EXECUTE FUNCTION app.memberships_guard();
CREATE OR REPLACE TRIGGER memberships_log AFTER INSERT OR UPDATE OR DELETE ON public.memberships
  FOR EACH ROW EXECUTE FUNCTION app.memberships_log();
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
    CASE WHEN OLD.phone IS DISTINCT FROM NEW.phone THEN 'phone' END,
    CASE WHEN OLD.landline_whatsapp IS DISTINCT FROM NEW.landline_whatsapp THEN 'whatsapp' END);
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
-- A row's next revision (docs/forms.md, "Someone else's save"): a statement names the one its form showed, and one another save left behind is refused; none named is the row's own.
CREATE OR REPLACE FUNCTION app.next_revision(seen int, held int) RETURNS int
  LANGUAGE plpgsql IMMUTABLE SET search_path = ''
  AS $$
BEGIN
  IF seen <> held THEN
    RAISE EXCEPTION 'saved_elsewhere' USING ERRCODE = 'MB051';
  END IF;
  RETURN held + 1;
END
$$;

-- «¿Este fijo tiene WhatsApp?» (F2-J3): only a landline keeps its mark, whoever writes the phone (shops_landline_whatsapp). A change of the details counts a revision and says who made it.
CREATE OR REPLACE FUNCTION app.shops_line() RETURNS trigger
  LANGUAGE plpgsql SET search_path = ''
  AS $$
BEGIN
  NEW.landline_whatsapp := coalesce(NEW.phone ~ '^[24]', false) AND NEW.landline_whatsapp;
  IF TG_OP = 'INSERT' THEN RETURN NEW; END IF;
  IF (NEW.name, NEW.canton, NEW.phone, NEW.landline_whatsapp)
     IS DISTINCT FROM (OLD.name, OLD.canton, OLD.phone, OLD.landline_whatsapp) THEN
    NEW.revision := app.next_revision(NEW.revision, OLD.revision);
    NEW.updated_by := app.profile_id();
  ELSE
    NEW.revision := OLD.revision;
  END IF;
  RETURN NEW;
END
$$;
CREATE OR REPLACE TRIGGER shops_line BEFORE INSERT OR UPDATE ON public.shops
  FOR EACH ROW EXECUTE FUNCTION app.shops_line();

-- Only owners read the trail; the policy asks the database for the acting member's role.
DROP POLICY IF EXISTS membership_events_owner ON public.membership_events;
CREATE POLICY membership_events_owner ON public.membership_events
  FOR SELECT TO app_user
  USING (shop_id = (SELECT app.shop_id()) AND (SELECT app.actor_role()) = 'owner');

-- 8. A person before any shop (as app_self): their own profile, memberships and those shops' names.
GRANT SELECT (id, name, phone, role_form, email, revision) ON public.profiles TO app_self;
-- No INSERT on profiles: a profile comes only from app.create_profile (F2-C's follow-up, docs/f2.md).
GRANT UPDATE (name, phone, role_form, email, revision, updated_at) ON public.profiles TO app_self;
-- «Mi perfil»'s changes count a revision, as a shop's: another tab of the same person is another save; a sign-in's address is not one.
CREATE OR REPLACE FUNCTION app.profiles_revision() RETURNS trigger
  LANGUAGE plpgsql SET search_path = ''
  AS $$
BEGIN
  IF (NEW.name, NEW.phone, NEW.role_form) IS DISTINCT FROM (OLD.name, OLD.phone, OLD.role_form) THEN
    NEW.revision := app.next_revision(NEW.revision, OLD.revision);
  ELSE
    NEW.revision := OLD.revision;
  END IF;
  RETURN NEW;
END
$$;
CREATE OR REPLACE TRIGGER profiles_revision BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION app.profiles_revision();
GRANT SELECT (shop_id, profile_id, role) ON public.memberships TO app_self;
GRANT SELECT (id, name) ON public.shops TO app_self;
DROP POLICY IF EXISTS profiles_own_read ON public.profiles;
CREATE POLICY profiles_own_read ON public.profiles
  FOR SELECT TO app_self
  USING (id = (SELECT app.profile_id()));
DROP POLICY IF EXISTS profiles_own_create ON public.profiles;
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
GRANT INSERT (id, name, role_form, email) ON public.profiles TO app_onboarding;
DROP POLICY IF EXISTS profiles_onboarding_create ON public.profiles;
CREATE POLICY profiles_onboarding_create ON public.profiles
  FOR INSERT TO app_onboarding
  WITH CHECK (id = (SELECT app.profile_id()));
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

-- The three-argument one opened a shop without an invitation; only the code before F1-K's merge called it.
DROP FUNCTION IF EXISTS app.create_shop(text, text, text);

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
        SELECT 1 FROM public.invitation_emails e WHERE e.token_hash = link_hash AND e.status <> 'failed'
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
        SELECT 1 FROM public.invitation_emails e WHERE e.token_hash = link_hash AND e.status <> 'failed'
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

-- A shop invitation's columns these functions read, and the one change they make: its use.
GRANT SELECT (id, email, kind, person_name, shop_name, token_hash, pilot_request_id, created_at, expires_at,
              used_at, used_by, revoked_at),
  UPDATE (used_at, used_by, opened_shop_id) ON public.shop_invitations TO app_onboarding;
GRANT SELECT (token_hash, status) ON public.shop_invitation_emails TO app_onboarding;
GRANT SELECT (superseded_at) ON public.invitations TO app_onboarding;
DROP POLICY IF EXISTS shop_invitations_onboarding_read ON public.shop_invitations;
CREATE POLICY shop_invitations_onboarding_read ON public.shop_invitations
  FOR SELECT TO app_onboarding
  USING (true);
DROP POLICY IF EXISTS shop_invitations_onboarding_use ON public.shop_invitations;
CREATE POLICY shop_invitations_onboarding_use ON public.shop_invitations
  FOR UPDATE TO app_onboarding
  USING (true)
  WITH CHECK (used_by = (SELECT app.profile_id()));
DROP POLICY IF EXISTS shop_invitation_emails_onboarding_read ON public.shop_invitation_emails;
CREATE POLICY shop_invitation_emails_onboarding_read ON public.shop_invitation_emails
  FOR SELECT TO app_onboarding
  USING (true);
-- The pilot request a used invitation came from becomes a client: its retention keeps it.
GRANT SELECT (id, client_since), UPDATE (client_since) ON public.pilot_requests TO app_onboarding;
DROP POLICY IF EXISTS pilot_requests_onboarding_client ON public.pilot_requests;
CREATE POLICY pilot_requests_onboarding_client ON public.pilot_requests
  FOR ALL TO app_onboarding
  USING (EXISTS (SELECT 1 FROM public.shop_invitations i
                 WHERE i.pilot_request_id = pilot_requests.id AND i.used_by = (SELECT app.profile_id())))
  WITH CHECK (true);

-- The person's address as Auth verified it, lower case, or null: Supabase's pattern, a function of the deploy role.
CREATE OR REPLACE FUNCTION app.verified_email() RETURNS text
  LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
  AS $$
BEGIN
  RETURN (SELECT lower(btrim(u.email)) FROM auth.users u
          WHERE u.id = app.profile_id() AND u.email_confirmed_at IS NOT NULL);
END
$$;

-- What a shop invitation's link offers, signed out too; with no link, the person's open one by their verified address.
DROP FUNCTION IF EXISTS app.shop_invitation_offer(text);
CREATE FUNCTION app.shop_invitation_offer(link_hash text)
  RETURNS TABLE (problem text, email text, kind public.shop_invitation_kind, person_name text, shop_name text,
                 expires_at timestamptz, mine boolean)
  LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
  AS $$
DECLARE
  address text := CASE WHEN app.profile_id() IS NULL THEN NULL ELSE app.verified_email() END;
  i record;
  found_one boolean := false;
BEGIN
  IF link_hash IS NULL THEN
    SELECT inv.email, inv.kind, inv.person_name, inv.shop_name, inv.expires_at, inv.used_at, inv.revoked_at INTO i
    FROM public.shop_invitations inv
    WHERE address IS NOT NULL AND inv.email = address
      AND inv.used_at IS NULL AND inv.revoked_at IS NULL AND inv.expires_at > now()
    ORDER BY inv.created_at DESC LIMIT 1;
    found_one := FOUND;
  ELSIF link_hash ~ '^[0-9a-f]{64}$' THEN
    SELECT inv.email, inv.kind, inv.person_name, inv.shop_name, inv.expires_at, inv.used_at, inv.revoked_at INTO i
    FROM public.shop_invitations inv WHERE inv.token_hash = link_hash;
    found_one := FOUND;
  END IF;
  IF NOT found_one THEN
    problem := CASE WHEN link_hash IS NOT NULL AND EXISTS (
        SELECT 1 FROM public.shop_invitation_emails e WHERE e.token_hash = link_hash AND e.status <> 'failed'
      ) THEN 'replaced' ELSE 'not_found' END;
    RETURN NEXT;
    RETURN;
  END IF;
  shop_name := i.shop_name;
  IF i.revoked_at IS NOT NULL THEN problem := 'revoked';
  ELSIF i.used_at IS NOT NULL THEN problem := 'used';
  ELSIF i.expires_at <= now() THEN problem := 'expired';
  ELSE
    email := i.email;
    kind := i.kind;
    person_name := i.person_name;
    expires_at := i.expires_at;
    mine := address IS NOT NULL AND address = i.email;
  END IF;
  mine := COALESCE(mine, false);
  RETURN NEXT;
END
$$;

-- A new shop from an invitation for the verified address: invitation, then profile locked; used in the same transaction.
CREATE OR REPLACE FUNCTION app.create_shop(link_hash text, shop_name text, shop_canton text, shop_phone text)
  RETURNS uuid
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
  AS $$
DECLARE
  me uuid := app.profile_id();
  address text;
  inv record;
  made uuid;
BEGIN
  IF me IS NULL THEN
    RAISE EXCEPTION 'no_person' USING ERRCODE = 'MB011';
  END IF;
  shop_name := btrim(shop_name, E' \t\r\n');
  IF shop_name IS NULL OR char_length(shop_name) NOT BETWEEN 1 AND 120
     OR shop_canton IS NULL OR NOT EXISTS (SELECT 1 FROM public.cantons c WHERE c.code = shop_canton)
     OR shop_phone IS NULL OR shop_phone !~ '^[2-8][0-9]{3}-[0-9]{4}$' THEN
    RAISE EXCEPTION 'invalid_input' USING ERRCODE = 'MB012';
  END IF;
  address := app.verified_email();
  IF link_hash IS NULL THEN
    SELECT i.id, i.email, i.used_at, i.revoked_at, i.expires_at, i.pilot_request_id INTO inv
    FROM public.shop_invitations i
    WHERE address IS NOT NULL AND i.email = address
      AND i.used_at IS NULL AND i.revoked_at IS NULL AND i.expires_at > now()
    ORDER BY i.created_at DESC LIMIT 1
    FOR UPDATE;
  ELSE
    SELECT i.id, i.email, i.used_at, i.revoked_at, i.expires_at, i.pilot_request_id INTO inv
    FROM public.shop_invitations i WHERE i.token_hash = link_hash
    FOR UPDATE;
  END IF;
  IF NOT FOUND OR inv.used_at IS NOT NULL OR inv.revoked_at IS NOT NULL OR inv.expires_at <= now() THEN
    RAISE EXCEPTION 'shop_invitation_unusable' USING ERRCODE = 'MB015';
  END IF;
  IF address IS NULL OR address <> inv.email THEN
    RAISE EXCEPTION 'shop_invitation_wrong_account' USING ERRCODE = 'MB016';
  END IF;
  PERFORM 1 FROM public.profiles p WHERE p.id = me FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'no_person: a profile first' USING ERRCODE = 'MB011';
  END IF;
  INSERT INTO public.shops (name, canton, phone, updated_at)
  VALUES (shop_name, shop_canton, shop_phone, now())
  RETURNING id INTO made;
  INSERT INTO public.memberships (shop_id, profile_id, role, updated_at)
  VALUES (made, me, 'owner', now());
  UPDATE public.shop_invitations SET used_at = now(), used_by = me, opened_shop_id = made WHERE id = inv.id;
  IF inv.pilot_request_id IS NOT NULL THEN
    UPDATE public.pilot_requests SET client_since = now()
    WHERE id = inv.pilot_request_id AND client_since IS NULL;
  END IF;
  RETURN made;
END
$$;

-- The person's open invitations by their verified address: to open a shop first, then to join one.
CREATE OR REPLACE FUNCTION app.pending_invitations()
  RETURNS TABLE (kind text, invitation uuid, shop_name text, invited_role public.role, expires_at timestamptz)
  LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
  AS $$
DECLARE
  address text;
BEGIN
  IF app.profile_id() IS NULL THEN
    RAISE EXCEPTION 'no_person' USING ERRCODE = 'MB011';
  END IF;
  address := app.verified_email();
  IF address IS NULL THEN RETURN; END IF;
  RETURN QUERY
    SELECT 'shop'::text, i.id, i.shop_name, NULL::public.role, i.expires_at
    FROM public.shop_invitations i
    WHERE i.email = address AND i.used_at IS NULL AND i.revoked_at IS NULL AND i.expires_at > now()
    UNION ALL
    SELECT 'team'::text, t.id, s.name, t.role, t.expires_at
    FROM public.invitations t JOIN public.shops s ON s.id = t.shop_id
    WHERE t.email = address AND t.accepted_at IS NULL AND t.revoked_at IS NULL AND t.superseded_at IS NULL
      AND t.expires_at > now()
      AND NOT EXISTS (SELECT 1 FROM public.memberships m
                      WHERE m.shop_id = t.shop_id AND m.profile_id = app.profile_id())
    ORDER BY 1, 5;
END
$$;

-- Joins the shop of a team invitation sent to the verified address, found by its id: no link needed.
CREATE OR REPLACE FUNCTION app.accept_email_invitation(invitation uuid)
  RETURNS TABLE (problem text, shop uuid)
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
  AS $$
DECLARE
  me uuid := app.profile_id();
  address text;
  i record;
BEGIN
  IF me IS NULL THEN
    RAISE EXCEPTION 'no_person' USING ERRCODE = 'MB011';
  END IF;
  address := app.verified_email();
  SELECT inv.id, inv.shop_id, inv.role, inv.expires_at, inv.accepted_at, inv.revoked_at, inv.superseded_at
    INTO i
  FROM public.invitations inv
  WHERE inv.id = invitation AND address IS NOT NULL AND inv.email = address
  FOR UPDATE;
  IF NOT FOUND THEN problem := 'not_found';
  ELSIF i.revoked_at IS NOT NULL THEN problem := 'revoked';
  ELSIF i.accepted_at IS NOT NULL THEN problem := 'used';
  ELSIF i.superseded_at IS NOT NULL OR i.expires_at <= now() THEN problem := 'expired';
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

-- A profile only on the way to an invitation: an open team link, or an open one for the verified address.
CREATE OR REPLACE FUNCTION app.create_profile(link_hash text, person_name text, form public.role_form)
  RETURNS boolean
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
  AS $$
DECLARE
  me uuid := app.profile_id();
  address text;
  n integer;
BEGIN
  IF me IS NULL THEN
    RAISE EXCEPTION 'no_person' USING ERRCODE = 'MB011';
  END IF;
  IF EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = me) THEN
    RETURN false;
  END IF;
  address := app.verified_email();
  IF NOT (
    (link_hash IS NOT NULL AND link_hash ~ '^[0-9a-f]{64}$' AND EXISTS (
      SELECT 1 FROM public.invitations i
      WHERE i.token_hash = link_hash AND i.accepted_at IS NULL AND i.revoked_at IS NULL
        AND i.expires_at > now() AND (i.email IS NULL OR i.email = address)))
    OR (address IS NOT NULL AND EXISTS (
      SELECT 1 FROM public.invitations i
      WHERE i.email = address AND i.accepted_at IS NULL AND i.revoked_at IS NULL
        AND i.superseded_at IS NULL AND i.expires_at > now()))
    OR (address IS NOT NULL AND EXISTS (
      SELECT 1 FROM public.shop_invitations s
      WHERE s.email = address AND s.used_at IS NULL AND s.revoked_at IS NULL AND s.expires_at > now()))
  ) THEN
    RAISE EXCEPTION 'profile_not_allowed' USING ERRCODE = 'MB027';
  END IF;
  INSERT INTO public.profiles (id, name, role_form, email)
  VALUES (me, btrim(person_name, E' \t\r\n'), form, address)
  ON CONFLICT (id) DO NOTHING;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n > 0;
END
$$;

-- Whether the person, now in no shop, last left one because another member removed them (R9).
CREATE OR REPLACE FUNCTION app.was_removed() RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  AS $$ SELECT NOT EXISTS (SELECT 1 FROM public.memberships m WHERE m.profile_id = app.profile_id())
           AND COALESCE((SELECT e.action = 'member.removed' FROM public.membership_events e
                         WHERE e.subject_id = app.profile_id()
                           AND e.action IN ('member.added', 'member.removed', 'member.left')
                         ORDER BY e.seq DESC LIMIT 1), false) $$;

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
-- Up to 100 expired rows leave with each claim, as the owner: a backlog never stalls a claim. The batch is taken once: rerun per row, SKIP LOCKED would hand out the next 100.
CREATE OR REPLACE FUNCTION app.form_submissions_sweep() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
  AS $$
BEGIN
  WITH due AS MATERIALIZED (
    SELECT f.key FROM public.form_submissions f WHERE f.expires_at <= now()
    ORDER BY f.expires_at LIMIT 100 FOR UPDATE SKIP LOCKED)
  DELETE FROM public.form_submissions s USING due WHERE s.key = due.key;
  RETURN NULL;
END
$$;
CREATE OR REPLACE TRIGGER form_submissions_sweep AFTER INSERT ON public.form_submissions
  FOR EACH STATEMENT EXECUTE FUNCTION app.form_submissions_sweep();

-- A reload's values (docs/forms.md, "A reload's values"): app_form keeps one for the person app.form_person names, and reads it back, live only.
ALTER TABLE public.form_reloads FORCE ROW LEVEL SECURITY;
CREATE OR REPLACE FUNCTION app.form_person() RETURNS uuid
  LANGUAGE sql STABLE SET search_path = ''
  AS $$ SELECT nullif(current_setting('app.form_person', true), '')::uuid $$;
-- Guillermo's default, changeable: live reloads one person may hold.
CREATE OR REPLACE FUNCTION app.form_reloads_per_person() RETURNS integer
  LANGUAGE sql IMMUTABLE SET search_path = ''
  AS $$ SELECT 20 $$;
GRANT SELECT (key, person, sealed, expires_at), INSERT (key, person, sealed)
  ON public.form_reloads TO app_form;
DROP POLICY IF EXISTS form_reloads_read ON public.form_reloads;
CREATE POLICY form_reloads_read ON public.form_reloads
  FOR SELECT TO app_form
  USING (key = (SELECT app.form_key()) AND person = (SELECT app.form_person()) AND expires_at > now());
DROP POLICY IF EXISTS form_reloads_keep ON public.form_reloads;
CREATE POLICY form_reloads_keep ON public.form_reloads
  FOR INSERT TO app_form
  WITH CHECK (key = (SELECT app.form_key()) AND person = (SELECT app.form_person()));
-- The limit for every writer, under a lock per person; as the owner, since app_form sees only the row it names.
CREATE OR REPLACE FUNCTION app.form_reloads_guard() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
  AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('form_reloads:' || NEW.person::text));
  IF (SELECT count(*) FROM public.form_reloads r
      WHERE r.person = NEW.person AND r.expires_at > now()) >= app.form_reloads_per_person() THEN
    RAISE EXCEPTION 'form_reload_limit' USING ERRCODE = 'MB035';
  END IF;
  RETURN NEW;
END
$$;
CREATE OR REPLACE TRIGGER form_reloads_guard BEFORE INSERT ON public.form_reloads
  FOR EACH ROW EXECUTE FUNCTION app.form_reloads_guard();
-- Up to 100 expired rows leave with each new one, as form_submissions_sweep; the daily job takes the rest (section 12).
CREATE OR REPLACE FUNCTION app.form_reloads_sweep() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
  AS $$
BEGIN
  WITH due AS MATERIALIZED (
    SELECT f.key FROM public.form_reloads f WHERE f.expires_at <= now()
    ORDER BY f.expires_at LIMIT 100 FOR UPDATE SKIP LOCKED)
  DELETE FROM public.form_reloads s USING due WHERE s.key = due.key;
  RETURN NULL;
END
$$;
CREATE OR REPLACE TRIGGER form_reloads_sweep AFTER INSERT ON public.form_reloads
  FOR EACH STATEMENT EXECUTE FUNCTION app.form_reloads_sweep();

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
-- Unused shop invitations (/privacidad): 90 days after they expired or were revoked; a used one stays with its shop.
GRANT SELECT (id, used_at, revoked_at, expires_at), DELETE ON public.shop_invitations TO app_job;
DROP POLICY IF EXISTS shop_invitations_expired_read ON public.shop_invitations;
CREATE POLICY shop_invitations_expired_read ON public.shop_invitations
  FOR SELECT TO app_job
  USING ((SELECT app.job_kind()) = 'shop_invitation_retention'
         AND used_at IS NULL AND LEAST(revoked_at, expires_at) < now() - interval '90 days');
DROP POLICY IF EXISTS shop_invitations_expired_delete ON public.shop_invitations;
CREATE POLICY shop_invitations_expired_delete ON public.shop_invitations
  FOR DELETE TO app_job
  USING ((SELECT app.job_kind()) = 'shop_invitation_retention'
         AND used_at IS NULL AND LEAST(revoked_at, expires_at) < now() - interval '90 days');
-- A reload's values (section 11): what no new one swept goes daily, once expired.
GRANT SELECT (key, expires_at), DELETE ON public.form_reloads TO app_job;
DROP POLICY IF EXISTS form_reloads_expired_read ON public.form_reloads;
CREATE POLICY form_reloads_expired_read ON public.form_reloads
  FOR SELECT TO app_job
  USING ((SELECT app.job_kind()) = 'form_reload_retention' AND expires_at <= now());
DROP POLICY IF EXISTS form_reloads_expired_delete ON public.form_reloads;
CREATE POLICY form_reloads_expired_delete ON public.form_reloads
  FOR DELETE TO app_job
  USING ((SELECT app.job_kind()) = 'form_reload_retention' AND expires_at <= now());
-- The IP hash's hour (/privacidad): the quota counts one hour back, so the daily job empties it after that.
GRANT UPDATE (ip_hash) ON public.pilot_requests TO app_job;
DROP POLICY IF EXISTS pilot_requests_ip_read ON public.pilot_requests;
CREATE POLICY pilot_requests_ip_read ON public.pilot_requests
  FOR SELECT TO app_job
  USING ((SELECT app.job_kind()) = 'pilot_ip_retention' AND created_at < now() - interval '1 hour');
DROP POLICY IF EXISTS pilot_requests_ip_clear ON public.pilot_requests;
CREATE POLICY pilot_requests_ip_clear ON public.pilot_requests
  FOR UPDATE TO app_job
  USING ((SELECT app.job_kind()) = 'pilot_ip_retention'
         AND created_at < now() - interval '1 hour' AND ip_hash IS NOT NULL)
  WITH CHECK ((SELECT app.job_kind()) = 'pilot_ip_retention' AND ip_hash IS NULL);
-- The next 100 still to clear, oldest first, as JOB_BATCH: their ids only, since app_job may not read the hash.
CREATE OR REPLACE FUNCTION app.pilot_ip_hashes_due() RETURNS SETOF uuid
  LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
  AS $$
BEGIN
  IF app.job_kind() IS DISTINCT FROM 'pilot_ip_retention' THEN
    RAISE EXCEPTION 'role_not_allowed' USING ERRCODE = 'MB003';
  END IF;
  RETURN QUERY SELECT r.id FROM public.pilot_requests r
    WHERE r.ip_hash IS NOT NULL AND r.created_at < now() - interval '1 hour'
    ORDER BY r.created_at LIMIT 100;
END
$$;
-- What Auth keeps of an account outside auth.users, which nothing cascades to: its log entries (the address in the payload) and its OAuth flows (docs/tenancy.md, "Accounts without a shop").
CREATE OR REPLACE FUNCTION app.forget_auth_log(account uuid, address text) RETURNS void
  LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = ''
  AS $$
  DELETE FROM auth.flow_state f WHERE f.user_id = account;
  DELETE FROM auth.audit_log_entries e
  WHERE e.payload->>'actor_id' = account::text
     OR e.payload#>>'{traits,user_id}' = account::text
     OR (address IS NOT NULL AND (lower(e.payload->>'actor_username') = address
                                  OR lower(e.payload#>>'{traits,user_email}') = address)) $$;
-- Whether an address still has an open invitation of either kind, so no deleter takes an account one waits for.
CREATE OR REPLACE FUNCTION app.invitation_waits_for(address text) RETURNS boolean
  LANGUAGE sql STABLE SET search_path = ''
  AS $$ SELECT EXISTS (SELECT 1 FROM public.shop_invitations i
                       WHERE i.email = address AND i.used_at IS NULL AND i.revoked_at IS NULL AND i.expires_at > now())
            OR EXISTS (SELECT 1 FROM public.invitations t
                       WHERE t.email = address AND t.accepted_at IS NULL AND t.revoked_at IS NULL
                         AND t.superseded_at IS NULL AND t.expires_at > now()) $$;
-- Accounts with only their address (/privacidad): 30 days after their last sign-in, unless an invitation waits for them; Auth's own rows follow by their keys (docs/tenancy.md).
DROP FUNCTION IF EXISTS app.delete_empty_accounts();
-- Given one account (a Google sign-in that found none), that one now, whatever its age.
CREATE OR REPLACE FUNCTION app.delete_empty_accounts(account uuid DEFAULT NULL) RETURNS integer
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
  AS $$
DECLARE
  n integer := 0;
  r record;
BEGIN
  IF app.job_kind() IS DISTINCT FROM 'account_cleanup' THEN
    RAISE EXCEPTION 'role_not_allowed' USING ERRCODE = 'MB003';
  END IF;
  -- 100 a call, as JOB_BATCH, by Auth's primary key: auth.users has no index of ours on a date, so nothing sorts it.
  FOR r IN
    SELECT u.id, lower(btrim(u.email)) AS email FROM auth.users u
    WHERE (CASE WHEN account IS NULL
                THEN COALESCE(u.last_sign_in_at, u.created_at) < now() - interval '30 days'
                     AND u.created_at < now() - interval '30 days'
                ELSE u.id = account END)
      AND NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = u.id)
      AND NOT app.invitation_waits_for(lower(btrim(u.email)))
    ORDER BY u.id
    LIMIT 100
  LOOP
    PERFORM app.forget_auth_log(r.id, r.email);
    DELETE FROM auth.users u WHERE u.id = r.id;
    n := n + 1;
  END LOOP;
  RETURN n;
END
$$;
-- Named accounts with no shop (/privacidad, decision 3): 90 days after leaving the last shop, or after the profile was made; never an admin, a member, or an address an invitation waits for.
CREATE OR REPLACE FUNCTION app.delete_abandoned_accounts() RETURNS integer
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
  AS $$
DECLARE
  n integer := 0;
  r record;
BEGIN
  IF app.job_kind() IS DISTINCT FROM 'abandoned_account_cleanup' THEN
    RAISE EXCEPTION 'role_not_allowed' USING ERRCODE = 'MB003';
  END IF;
  -- 100 a call, oldest first by profiles_created_at_idx (GREATEST's first term), as JOB_BATCH: the job calls again until one comes back short.
  FOR r IN
    SELECT p.id
    FROM public.profiles p JOIN auth.users u ON u.id = p.id
    WHERE p.created_at < now() - interval '90 days'
      AND NOT EXISTS (SELECT 1 FROM public.memberships m WHERE m.profile_id = p.id)
      AND NOT EXISTS (SELECT 1 FROM public.platform_admins a WHERE a.profile_id = p.id)
      AND GREATEST(p.created_at, (SELECT max(e.created_at) FROM public.membership_events e
                                  WHERE e.subject_id = p.id AND e.action IN ('member.left', 'member.removed')))
          < now() - interval '90 days'
      AND NOT app.invitation_waits_for(lower(btrim(u.email)))
    ORDER BY p.created_at, p.id
    LIMIT 100
  LOOP
    -- profiles_account (section 17) takes the Auth user and Auth's log of it with the profile.
    DELETE FROM public.profiles WHERE id = r.id;
    n := n + 1;
  END LOOP;
  RETURN n;
END
$$;
-- Auth's log (/privacidad): entries past 90 days and OAuth flow rows past a day, 100 of each a call by Auth's primary keys, as the empty accounts.
CREATE OR REPLACE FUNCTION app.prune_auth_log() RETURNS integer
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
  AS $$
DECLARE
  entries integer;
  flows integer;
BEGIN
  IF app.job_kind() IS DISTINCT FROM 'auth_log_retention' THEN
    RAISE EXCEPTION 'role_not_allowed' USING ERRCODE = 'MB003';
  END IF;
  DELETE FROM auth.audit_log_entries e WHERE e.id IN (
    SELECT o.id FROM auth.audit_log_entries o WHERE o.created_at < now() - interval '90 days'
    ORDER BY o.id LIMIT 100);
  GET DIAGNOSTICS entries = ROW_COUNT;
  -- Supabase's own cleanup of these is off by default.
  DELETE FROM auth.flow_state f WHERE f.id IN (
    SELECT o.id FROM auth.flow_state o WHERE o.created_at < now() - interval '1 day'
    ORDER BY o.id LIMIT 100);
  GET DIAGNOSTICS flows = ROW_COUNT;
  RETURN entries + flows;
END
$$;

-- 13. The platform's admin (as app_operator, docs/tenancy.md, "The platform operator"): platform data only, with two factors.
ALTER TABLE public.shop_invitations FORCE ROW LEVEL SECURITY;
ALTER TABLE public.shop_invitation_emails FORCE ROW LEVEL SECURITY;
ALTER TABLE public.platform_admins FORCE ROW LEVEL SECURITY;
ALTER TABLE public.admin_events FORCE ROW LEVEL SECURITY;
-- Listed in platform_admins (only Supabase's SQL editor writes it) and signed in with the second factor; false, never null, so NOT holds.
CREATE OR REPLACE FUNCTION app.is_admin() RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  AS $$ SELECT coalesce(app.aal() = 'aal2', false) AND EXISTS (
          SELECT 1 FROM public.platform_admins a WHERE a.profile_id = app.profile_id()) $$;
-- Whether the person is listed, factor aside: only where the server sends them (enrolment, the challenge).
CREATE OR REPLACE FUNCTION app.admin_listed() RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  AS $$ SELECT EXISTS (SELECT 1 FROM public.platform_admins a WHERE a.profile_id = app.profile_id()) $$;
-- An admin is never a shop's member, either way round, under one lock per person (docs/tenancy.md, "The platform operator").
CREATE OR REPLACE FUNCTION app.admin_only() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
  AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('admin_only:' || NEW.profile_id::text));
  IF EXISTS (SELECT 1 FROM public.platform_admins a JOIN public.memberships m ON m.profile_id = a.profile_id
             WHERE a.profile_id = NEW.profile_id) THEN
    RAISE EXCEPTION 'admin_only' USING ERRCODE = 'MB025';
  END IF;
  RETURN NULL;
END
$$;
CREATE OR REPLACE TRIGGER memberships_admin_only AFTER INSERT ON public.memberships
  FOR EACH ROW EXECUTE FUNCTION app.admin_only();
CREATE OR REPLACE TRIGGER platform_admins_admin_only AFTER INSERT OR UPDATE ON public.platform_admins
  FOR EACH ROW EXECUTE FUNCTION app.admin_only();
-- What an address is, for an admin's Invitar form only: an admin's, an account with a profile, or a new person's.
CREATE OR REPLACE FUNCTION app.admin_address_kind(address text) RETURNS text
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  AS $$ SELECT CASE
          WHEN NOT app.is_admin() THEN NULL
          WHEN EXISTS (SELECT 1 FROM auth.users u JOIN public.platform_admins a ON a.profile_id = u.id
                       WHERE lower(btrim(u.email)) = lower(btrim(address))) THEN 'admin'
          WHEN EXISTS (SELECT 1 FROM auth.users u JOIN public.profiles p ON p.id = u.id
                       WHERE lower(btrim(u.email)) = lower(btrim(address))) THEN 'existing_account'
          ELSE 'new_person' END $$;
-- SHOP_INVITATIONS_PER_DAY and SHOP_INVITATION_EMAILS_PER_HOUR, the server's own (tests keep them equal).
CREATE OR REPLACE FUNCTION app.shop_invitations_per_day() RETURNS int
  LANGUAGE sql IMMUTABLE SET search_path = '' AS $$ SELECT 20 $$;
CREATE OR REPLACE FUNCTION app.shop_invitation_emails_per_hour() RETURNS int
  LANGUAGE sql IMMUTABLE SET search_path = '' AS $$ SELECT 20 $$;

GRANT SELECT (id, created_at, name, shop, whatsapp, mechanics, consent_at, client_since)
  ON public.pilot_requests TO app_operator;
GRANT SELECT, INSERT (email, kind, person_name, shop_name, token_hash, pilot_request_id), UPDATE (revoked_at)
  ON public.shop_invitations TO app_operator;
GRANT SELECT, INSERT (invitation_id, token_hash) ON public.shop_invitation_emails TO app_operator;
GRANT SELECT ON public.admin_events TO app_operator;
DROP POLICY IF EXISTS pilot_requests_admin_read ON public.pilot_requests;
CREATE POLICY pilot_requests_admin_read ON public.pilot_requests
  FOR SELECT TO app_operator
  USING ((SELECT app.is_admin()));
DROP POLICY IF EXISTS shop_invitations_admin ON public.shop_invitations;
CREATE POLICY shop_invitations_admin ON public.shop_invitations
  FOR ALL TO app_operator
  USING ((SELECT app.is_admin()))
  WITH CHECK ((SELECT app.is_admin()));
DROP POLICY IF EXISTS shop_invitation_emails_admin ON public.shop_invitation_emails;
CREATE POLICY shop_invitation_emails_admin ON public.shop_invitation_emails
  FOR ALL TO app_operator
  USING ((SELECT app.is_admin()))
  WITH CHECK ((SELECT app.is_admin()));
DROP POLICY IF EXISTS admin_events_admin_read ON public.admin_events;
CREATE POLICY admin_events_admin_read ON public.admin_events
  FOR SELECT TO app_operator
  USING ((SELECT app.is_admin()));

-- An admin's invitation is the database's to date and sign: 14 days, the admin writing it; a revocation too.
CREATE OR REPLACE FUNCTION app.shop_invitations_dates() RETURNS trigger
  LANGUAGE plpgsql SET search_path = ''
  AS $$
BEGIN
  IF current_user <> 'app_operator' THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.created_at := now();
    NEW.expires_at := now() + interval '14 days';
    NEW.created_by := app.profile_id();
  ELSIF NEW.revoked_at IS NOT NULL AND OLD.revoked_at IS NULL THEN
    NEW.revoked_at := now();
    NEW.revoked_by := app.profile_id();
  END IF;
  RETURN NEW;
END
$$;

-- As the caller: one open invitation per address for every writer; the admin's 20 a day; afterwards only a revocation, a use or a resend's link.
CREATE OR REPLACE FUNCTION app.shop_invitations_guard() RETURNS trigger
  LANGUAGE plpgsql SET search_path = ''
  AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.used_at IS NOT NULL OR NEW.revoked_at IS NOT NULL THEN
      RAISE EXCEPTION 'shop_invitation_immutable' USING ERRCODE = 'MB020';
    END IF;
    -- The day's lock before the address's, always in that order: two inserts never wait on each other in a circle.
    IF current_user = 'app_operator' THEN
      PERFORM pg_advisory_xact_lock(hashtext('shop_invitations:day'));
      IF (SELECT count(*) FROM public.shop_invitations i WHERE i.created_at > now() - interval '24 hours')
         > app.shop_invitations_per_day() THEN
        RAISE EXCEPTION 'shop_invitation_daily_limit' USING ERRCODE = 'MB018';
      END IF;
    END IF;
    PERFORM pg_advisory_xact_lock(hashtext('shop_invitation:' || NEW.email));
    IF (SELECT count(*) FROM public.shop_invitations i
        WHERE i.email = NEW.email AND i.used_at IS NULL AND i.revoked_at IS NULL AND i.expires_at > now()) > 1 THEN
      RAISE EXCEPTION 'shop_invitation_open' USING ERRCODE = 'MB017';
    END IF;
    RETURN NULL;
  END IF;
  IF (NEW.id, NEW.email, NEW.kind, NEW.person_name, NEW.shop_name, NEW.created_by, NEW.created_at, NEW.expires_at)
       IS DISTINCT FROM (OLD.id, OLD.email, OLD.kind, OLD.person_name, OLD.shop_name, OLD.created_by,
                         OLD.created_at, OLD.expires_at)
     -- The pilot request may only go, when its own retention deletes it.
     OR (NEW.pilot_request_id IS DISTINCT FROM OLD.pilot_request_id AND NEW.pilot_request_id IS NOT NULL)
     OR (OLD.used_at IS NOT NULL
         AND (NEW.used_at, NEW.used_by, NEW.opened_shop_id) IS DISTINCT FROM (OLD.used_at, OLD.used_by, OLD.opened_shop_id))
     OR (OLD.revoked_at IS NOT NULL
         AND (NEW.revoked_at, NEW.revoked_by) IS DISTINCT FROM (OLD.revoked_at, OLD.revoked_by))
     OR (NEW.token_hash <> OLD.token_hash
         AND (OLD.used_at IS NOT NULL OR OLD.revoked_at IS NOT NULL
              OR NEW.used_at IS NOT NULL OR NEW.revoked_at IS NOT NULL)) THEN
    RAISE EXCEPTION 'shop_invitation_immutable' USING ERRCODE = 'MB020';
  END IF;
  -- Used once, while open by the database's clock.
  IF NEW.used_at IS NOT NULL AND OLD.used_at IS NULL
     AND (OLD.revoked_at IS NOT NULL OR OLD.expires_at <= now()) THEN
    RAISE EXCEPTION 'shop_invitation_unusable' USING ERRCODE = 'MB015';
  END IF;
  RETURN NULL;
END
$$;

-- For every writer: an existing account's invitation needs that address's profile, a new person's none; never an admin's address.
CREATE OR REPLACE FUNCTION app.shop_invitations_kind() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
  AS $$
DECLARE
  person uuid := (SELECT p.id FROM auth.users u JOIN public.profiles p ON p.id = u.id
                  WHERE lower(btrim(u.email)) = NEW.email LIMIT 1);
BEGIN
  IF person IS NOT NULL AND EXISTS (SELECT 1 FROM public.platform_admins a WHERE a.profile_id = person) THEN
    RAISE EXCEPTION 'admin_only' USING ERRCODE = 'MB025';
  END IF;
  IF (NEW.kind = 'existing_account') <> (person IS NOT NULL) THEN
    RAISE EXCEPTION 'shop_invitation_kind' USING ERRCODE = 'MB024';
  END IF;
  RETURN NULL;
END
$$;

-- The admin's log, written only here and by the email trigger below; the address only masked.
CREATE OR REPLACE FUNCTION app.shop_invitations_log() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
  AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.admin_events (actor_id, action, invitation_id, shop_name, email_masked)
    VALUES (NEW.created_by, 'invitation.created', NEW.id, NEW.shop_name, app.mask_email(NEW.email));
  ELSIF NEW.revoked_at IS NOT NULL AND OLD.revoked_at IS NULL THEN
    INSERT INTO public.admin_events (actor_id, action, invitation_id, shop_name, email_masked)
    VALUES (NEW.revoked_by, 'invitation.revoked', NEW.id, NEW.shop_name, app.mask_email(NEW.email));
  ELSIF NEW.used_at IS NOT NULL AND OLD.used_at IS NULL THEN
    INSERT INTO public.admin_events (actor_id, action, invitation_id, shop_name, email_masked)
    VALUES (NEW.used_by, 'invitation.used', NEW.id,
            (SELECT s.name FROM public.shops s WHERE s.id = NEW.opened_shop_id), app.mask_email(NEW.email));
  END IF;
  RETURN NULL;
END
$$;

CREATE OR REPLACE FUNCTION app.shop_invitation_emails_sender() RETURNS trigger
  LANGUAGE plpgsql SET search_path = ''
  AS $$
BEGIN
  IF current_user = 'app_operator' THEN NEW.sent_by := app.profile_id(); END IF;
  RETURN NEW;
END
$$;

-- As the caller: an admin's email only for an open invitation, within the platform's hourly limit.
CREATE OR REPLACE FUNCTION app.shop_invitation_emails_guard() RETURNS trigger
  LANGUAGE plpgsql SET search_path = ''
  AS $$
DECLARE
  inv record;
BEGIN
  IF current_user <> 'app_operator' THEN RETURN NULL; END IF;
  -- The invitation's row first, as a use takes it: no email for one used or revoked meanwhile.
  SELECT i.used_at, i.revoked_at, i.expires_at INTO inv
  FROM public.shop_invitations i WHERE i.id = NEW.invitation_id FOR UPDATE;
  IF NOT FOUND OR inv.used_at IS NOT NULL OR inv.revoked_at IS NOT NULL OR inv.expires_at <= now() THEN
    RAISE EXCEPTION 'shop_invitation_unusable' USING ERRCODE = 'MB015';
  END IF;
  -- Sent, or pending for under 5 minutes, counting this one.
  PERFORM pg_advisory_xact_lock(hashtext('shop_invitation_emails:hour'));
  IF (SELECT count(*) FROM public.shop_invitation_emails e
      WHERE e.sent_at > now() - interval '1 hour'
        AND (e.status = 'sent' OR (e.status = 'pending' AND e.sent_at >= now() - interval '5 minutes')))
     > app.shop_invitation_emails_per_hour() THEN
    RAISE EXCEPTION 'shop_invitation_email_limit' USING ERRCODE = 'MB019';
  END IF;
  RETURN NULL;
END
$$;

-- An email starts pending and answers once; once out, its link becomes the invitation's, and the log says so.
CREATE OR REPLACE FUNCTION app.shop_invitation_emails_log() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
  AS $$
DECLARE
  inv record;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'pending' THEN
      RAISE EXCEPTION 'invitation_email_immutable: an email starts pending' USING ERRCODE = 'MB010';
    END IF;
    -- The link is this email's from now (N3): what the email carries works, whatever becomes of its marks.
    UPDATE public.shop_invitations i SET token_hash = NEW.token_hash
    WHERE i.id = NEW.invitation_id AND i.token_hash IS DISTINCT FROM NEW.token_hash
      AND i.used_at IS NULL AND i.revoked_at IS NULL;
    RETURN NULL;
  END IF;
  IF OLD.status <> 'pending' OR NEW.status = 'pending'
     OR (NEW.invitation_id, NEW.token_hash, NEW.sent_at, NEW.sent_by)
        IS DISTINCT FROM (OLD.invitation_id, OLD.token_hash, OLD.sent_at, OLD.sent_by) THEN
    RAISE EXCEPTION 'invitation_email_immutable: only pending becomes sent or failed' USING ERRCODE = 'MB010';
  END IF;
  IF NEW.status = 'sent' THEN
    SELECT i.shop_name, i.email INTO inv FROM public.shop_invitations i WHERE i.id = NEW.invitation_id FOR UPDATE;
    INSERT INTO public.admin_events (actor_id, action, invitation_id, shop_name, email_masked)
    VALUES (COALESCE(NEW.sent_by, app.profile_id()),
            CASE WHEN EXISTS (SELECT 1 FROM public.shop_invitation_emails e
                              WHERE e.invitation_id = NEW.invitation_id AND e.id <> NEW.id AND e.status = 'sent')
                 THEN 'invitation.resent' ELSE 'invitation.sent' END,
            NEW.invitation_id, inv.shop_name, app.mask_email(inv.email));
  ELSIF NEW.status = 'failed' THEN
    -- Never went out: the link goes back to the newest email that may have, if this one still held it.
    UPDATE public.shop_invitations i SET token_hash = e.token_hash
    FROM (SELECT e.token_hash FROM public.shop_invitation_emails e
          WHERE e.invitation_id = NEW.invitation_id AND e.id <> NEW.id AND e.status <> 'failed'
          ORDER BY e.sent_at DESC, e.id DESC LIMIT 1) e
    WHERE i.id = NEW.invitation_id AND i.token_hash = NEW.token_hash
      AND i.used_at IS NULL AND i.revoked_at IS NULL;
  END IF;
  RETURN NULL;
END
$$;

-- An email's answer, once, by the admin who sent it.
CREATE OR REPLACE FUNCTION app.record_shop_invitation_email(email_id uuid, answer public.invitation_email_status)
  RETURNS boolean
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
  AS $$
DECLARE
  r record;
BEGIN
  IF answer IS NULL OR answer = 'pending' THEN
    RAISE EXCEPTION 'invitation_email_immutable: only pending becomes sent or failed' USING ERRCODE = 'MB010';
  END IF;
  IF NOT app.is_admin() THEN RETURN false; END IF;
  SELECT e.sent_by, e.status INTO r FROM public.shop_invitation_emails e WHERE e.id = email_id FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  IF r.sent_by IS DISTINCT FROM app.profile_id() THEN
    RAISE EXCEPTION 'role_not_allowed' USING ERRCODE = 'MB003';
  END IF;
  IF r.status <> 'pending' THEN RETURN false; END IF;
  UPDATE public.shop_invitation_emails SET status = answer WHERE id = email_id;
  RETURN true;
END
$$;

CREATE OR REPLACE TRIGGER shop_invitations_dates BEFORE INSERT OR UPDATE OF revoked_at ON public.shop_invitations
  FOR EACH ROW EXECUTE FUNCTION app.shop_invitations_dates();
CREATE OR REPLACE TRIGGER shop_invitations_guard AFTER INSERT OR UPDATE ON public.shop_invitations
  FOR EACH ROW EXECUTE FUNCTION app.shop_invitations_guard();
CREATE OR REPLACE TRIGGER shop_invitations_kind AFTER INSERT ON public.shop_invitations
  FOR EACH ROW EXECUTE FUNCTION app.shop_invitations_kind();
CREATE OR REPLACE TRIGGER shop_invitations_log AFTER INSERT OR UPDATE ON public.shop_invitations
  FOR EACH ROW EXECUTE FUNCTION app.shop_invitations_log();
CREATE OR REPLACE TRIGGER shop_invitation_emails_sender BEFORE INSERT ON public.shop_invitation_emails
  FOR EACH ROW EXECUTE FUNCTION app.shop_invitation_emails_sender();
CREATE OR REPLACE TRIGGER shop_invitation_emails_guard AFTER INSERT ON public.shop_invitation_emails
  FOR EACH ROW EXECUTE FUNCTION app.shop_invitation_emails_guard();
CREATE OR REPLACE TRIGGER shop_invitation_emails_log AFTER INSERT OR UPDATE ON public.shop_invitation_emails
  FOR EACH ROW EXECUTE FUNCTION app.shop_invitation_emails_log();

-- Each shop: its name, when it opened, and its owners' addresses; nothing from inside it.
CREATE OR REPLACE FUNCTION app.admin_shops()
  RETURNS TABLE (id uuid, name text, created_at timestamptz, owner_emails text[])
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  AS $$ SELECT s.id, s.name, s.created_at,
               array_remove(array_agg(p.email ORDER BY m.created_at), NULL)
        FROM public.shops s
        LEFT JOIN public.memberships m ON m.shop_id = s.id AND m.role = 'owner'
        LEFT JOIN public.profiles p ON p.id = m.profile_id
        WHERE app.is_admin()
        GROUP BY s.id
        ORDER BY s.created_at DESC $$;
-- The names of the people the log names, and no one else's.
CREATE OR REPLACE FUNCTION app.admin_names(people uuid[])
  RETURNS TABLE (id uuid, name text)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  AS $$ SELECT p.id, p.name FROM public.profiles p
        WHERE app.is_admin() AND p.id = ANY (people)
          AND (EXISTS (SELECT 1 FROM public.admin_events e WHERE e.actor_id = p.id)
               OR EXISTS (SELECT 1 FROM public.vehicle_catalog_decisions d WHERE d.actor_id = p.id)) $$;

-- 14. Sign-in codes asked for (as app_guest, docs/tenancy.md, "Sign-in codes"): hashes only, limited per IP and per address, before Auth is asked.
ALTER TABLE public.code_requests FORCE ROW LEVEL SECURITY;
-- CODE_REQUESTS_PER_IP and CODE_REQUESTS_PER_EMAIL, the server's own (tests/db/code-requests.test.ts keeps them equal).
CREATE OR REPLACE FUNCTION app.code_requests_per_ip() RETURNS int
  LANGUAGE sql IMMUTABLE SET search_path = '' AS $$ SELECT 10 $$;
CREATE OR REPLACE FUNCTION app.code_requests_per_email() RETURNS int
  LANGUAGE sql IMMUTABLE SET search_path = '' AS $$ SELECT 5 $$;
-- RESEND_AFTER, the server's own (src/server/auth/code-step.ts): the seconds between two codes for one address.
CREATE OR REPLACE FUNCTION app.code_request_interval() RETURNS int
  LANGUAGE sql IMMUTABLE SET search_path = '' AS $$ SELECT 60 $$;
GRANT INSERT (ip_hash, email_hash) ON public.code_requests TO app_guest;
DROP POLICY IF EXISTS code_requests_save ON public.code_requests;
CREATE POLICY code_requests_save ON public.code_requests
  FOR INSERT TO app_guest
  WITH CHECK (true);
-- How many one IP hash and one address hash asked for since then, and the seconds the address still waits: app_guest reads no row itself.
DROP FUNCTION IF EXISTS app.code_requests_since(text, text, timestamptz);
CREATE OR REPLACE FUNCTION app.code_requests_since(ip text, address text, since timestamptz)
  RETURNS TABLE (by_ip int, by_email int, email_wait int)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  AS $$ SELECT (SELECT count(*)::int FROM public.code_requests c WHERE c.ip_hash = ip AND c.created_at > since),
               (SELECT count(*)::int FROM public.code_requests c
                WHERE c.email_hash = address AND c.created_at > since),
               (SELECT COALESCE(GREATEST(0, ceil(extract(epoch FROM
                         max(c.created_at) + make_interval(secs => app.code_request_interval()) - now())))::int, 0)
                FROM public.code_requests c WHERE c.email_hash = address) $$;
-- Whether a code may go to an address: an account with a profile, or an open invitation by email; yes or no, nothing else.
CREATE OR REPLACE FUNCTION app.sign_in_allowed(address text) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  AS $$ WITH a AS (SELECT lower(btrim(address)) AS email)
        SELECT EXISTS (SELECT 1 FROM a, auth.users u JOIN public.profiles p ON p.id = u.id
                       WHERE lower(btrim(u.email)) = a.email)
            OR EXISTS (SELECT 1 FROM a, public.shop_invitations i
                       WHERE i.email = a.email AND i.used_at IS NULL AND i.revoked_at IS NULL
                         AND i.expires_at > now())
            OR EXISTS (SELECT 1 FROM a, public.invitations t
                       WHERE t.email = a.email AND t.accepted_at IS NULL AND t.revoked_at IS NULL
                         AND t.superseded_at IS NULL AND t.expires_at > now()) $$;
-- Whether a team link is open for an address (any, when it names none): only then does its sign-in make an account.
CREATE OR REPLACE FUNCTION app.team_link_allows(link_hash text, address text) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  AS $$ SELECT EXISTS (SELECT 1 FROM public.invitations t
                       WHERE t.token_hash = link_hash AND t.accepted_at IS NULL AND t.revoked_at IS NULL
                         AND t.expires_at > now()
                         AND (t.email IS NULL OR t.email = lower(btrim(address)))) $$;
-- Both limits and the address's minute for every writer, under the IP's lock then the address's, as the server takes them.
CREATE OR REPLACE FUNCTION app.code_requests_guard() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
  AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('code_requests:ip:' || NEW.ip_hash));
  PERFORM pg_advisory_xact_lock(hashtext('code_requests:email:' || NEW.email_hash));
  IF (SELECT count(*) FROM public.code_requests c
      WHERE c.ip_hash = NEW.ip_hash AND c.created_at > now() - interval '1 hour') >= app.code_requests_per_ip()
     OR (SELECT count(*) FROM public.code_requests c
         WHERE c.email_hash = NEW.email_hash AND c.created_at > now() - interval '1 hour')
        >= app.code_requests_per_email() THEN
    RAISE EXCEPTION 'code_request_limit' USING ERRCODE = 'MB021';
  END IF;
  IF EXISTS (SELECT 1 FROM public.code_requests c
             WHERE c.email_hash = NEW.email_hash
               AND c.created_at > now() - make_interval(secs => app.code_request_interval())) THEN
    RAISE EXCEPTION 'code_request_too_soon' USING ERRCODE = 'MB026';
  END IF;
  RETURN NEW;
END
$$;
CREATE OR REPLACE TRIGGER code_requests_guard BEFORE INSERT ON public.code_requests
  FOR EACH ROW EXECUTE FUNCTION app.code_requests_guard();
-- The daily job keeps none past the hour the limit counts.
GRANT SELECT (id, created_at), DELETE ON public.code_requests TO app_job;
DROP POLICY IF EXISTS code_requests_expired_read ON public.code_requests;
CREATE POLICY code_requests_expired_read ON public.code_requests
  FOR SELECT TO app_job
  USING ((SELECT app.job_kind()) = 'code_request_retention' AND created_at < now() - interval '1 hour');
DROP POLICY IF EXISTS code_requests_expired_delete ON public.code_requests;
CREATE POLICY code_requests_expired_delete ON public.code_requests
  FOR DELETE TO app_job
  USING ((SELECT app.job_kind()) = 'code_request_retention' AND created_at < now() - interval '1 hour');

-- 15. Auth's Before User Created hook (docs/tenancy.md, "Sign-in codes"): an account only for an invitation's address, or a team link the server allowed moments before.
ALTER TABLE public.signup_allowances FORCE ROW LEVEL SECURITY;
-- The hash an allowance holds of an address: lower-cased and trimmed, nothing else is ever stored.
CREATE OR REPLACE FUNCTION app.email_key(address text) RETURNS text
  LANGUAGE sql IMMUTABLE SET search_path = ''
  AS $$ SELECT CASE WHEN nullif(btrim(address), '') IS NULL THEN NULL
                    ELSE encode(sha256(convert_to(lower(btrim(address)), 'UTF8')), 'hex') END $$;
-- As app_guest, the server allows a team link's sign-up by address (a code), or by the link alone (Google, address still unknown): ten minutes, one live link-only row per link, expired ones swept.
CREATE OR REPLACE FUNCTION app.allow_signup(link_hash text, address text) RETURNS boolean
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
  AS $$
DECLARE
  email_key text := app.email_key(address);
BEGIN
  -- Taken once, as form_submissions_sweep's batch.
  WITH due AS MATERIALIZED (
    SELECT a.id FROM public.signup_allowances a WHERE a.expires_at <= now()
    ORDER BY a.expires_at LIMIT 100 FOR UPDATE SKIP LOCKED)
  DELETE FROM public.signup_allowances s USING due WHERE s.id = due.id;
  IF address IS NOT NULL THEN
    IF email_key IS NULL OR NOT app.team_link_allows(link_hash, address) THEN RETURN false; END IF;
    INSERT INTO public.signup_allowances (link_hash, email_hash) VALUES (link_hash, email_key);
    RETURN true;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.invitations t
    WHERE t.token_hash = link_hash AND t.accepted_at IS NULL AND t.revoked_at IS NULL AND t.expires_at > now()
  ) THEN RETURN false; END IF;
  UPDATE public.signup_allowances a SET expires_at = now() + interval '10 minutes'
    WHERE a.link_hash = allow_signup.link_hash AND a.email_hash IS NULL AND a.expires_at > now();
  IF NOT FOUND THEN
    INSERT INTO public.signup_allowances (link_hash) VALUES (link_hash);
  END IF;
  RETURN true;
END
$$;
-- Auth calls it as supabase_auth_admin before inserting a user; {} lets the account in, the error refuses it (403).
CREATE OR REPLACE FUNCTION app.before_user_created(event jsonb) RETURNS jsonb
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  AS $$
  WITH e AS (
    SELECT nullif(lower(btrim(event #>> '{user,email}')), '') AS email,
           coalesce(event #>> '{user,app_metadata,provider}', 'email') AS provider
  )
  SELECT CASE WHEN e.email IS NOT NULL AND (
      EXISTS (SELECT 1 FROM public.shop_invitations i
              WHERE i.email = e.email AND i.used_at IS NULL AND i.revoked_at IS NULL AND i.expires_at > now())
      OR EXISTS (SELECT 1 FROM public.invitations t
                 WHERE t.email = e.email AND t.accepted_at IS NULL AND t.revoked_at IS NULL
                   AND t.superseded_at IS NULL AND t.expires_at > now())
      OR EXISTS (SELECT 1 FROM public.signup_allowances a
                 WHERE a.expires_at > now()
                   AND (a.email_hash = app.email_key(e.email)
                        OR (a.email_hash IS NULL AND e.provider <> 'email'))
                   AND app.team_link_allows(a.link_hash, e.email)))
    THEN '{}'::jsonb
    ELSE jsonb_build_object('error', jsonb_build_object('http_code', 403,
      'message', 'Las cuentas se crean solo por invitación: entre con el enlace de su invitación.')) END
  FROM e $$;

-- 16. Customers and vehicles (as app_user, docs/f2.md): the guards normalize, date and hold R12; the logs write the rest.

-- The normalizers, twins of src/lib/normalize.ts (tests/db/normalize-parity.test.ts): null when the input is no value.
CREATE OR REPLACE FUNCTION app.strip_separators(input text) RETURNS text
  LANGUAGE sql IMMUTABLE SET search_path = ''
  AS $$ SELECT translate(input, E' \t\r\n' || chr(160) || '().-', '') $$;
CREATE OR REPLACE FUNCTION app.plate_key(input text, no_plate boolean) RETURNS text
  LANGUAGE plpgsql IMMUTABLE SET search_path = ''
  AS $$
DECLARE
  s text := app.strip_separators(input);
BEGIN
  IF s IS NULL OR s !~ '^[A-Za-zÑñ0-9]+$' THEN RETURN NULL; END IF;
  -- Ñ by hand: upper() follows the database's locale, which may know only ASCII.
  s := upper(translate(s, 'ñ', 'Ñ'));
  IF no_plate THEN
    RETURN CASE WHEN s ~ '^[A-ZÑ0-9]{1,20}$' THEN s END;
  END IF;
  RETURN CASE WHEN s ~ '^[A-ZÑ0-9]{1,10}$' AND s ~ '[0-9]' THEN s END;
END
$$;
CREATE OR REPLACE FUNCTION app.phone_e164(input text) RETURNS text
  LANGUAGE plpgsql IMMUTABLE SET search_path = ''
  AS $$
DECLARE
  s text := app.strip_separators(input);
  d text;
BEGIN
  IF s IS NULL THEN RETURN NULL; END IF;
  d := CASE WHEN left(s, 1) = '+' THEN substr(s, 2)
            WHEN left(s, 2) = '00' THEN substr(s, 3)
            WHEN s ~ '^[0-9]{8}$' THEN '506' || s
            WHEN s ~ '^506[0-9]{8}$' THEN s END;
  IF d IS NULL OR d !~ '^[1-9][0-9]{7,14}$' THEN RETURN NULL; END IF;
  IF left(d, 3) = '506' AND d !~ '^506[2-8][0-9]{7}$' THEN RETURN NULL; END IF;
  RETURN '+' || d;
END
$$;
CREATE OR REPLACE FUNCTION app.id_number_key(kind public.id_type, input text) RETURNS text
  LANGUAGE plpgsql IMMUTABLE SET search_path = ''
  AS $$
DECLARE
  t text := btrim(input, E' \t\r\n' || chr(160));
  m text[];
  k text := app.strip_separators(input);
BEGIN
  IF input IS NULL OR kind IS NULL THEN RETURN NULL; END IF;
  IF kind = 'cedula_fisica' THEN
    -- Written in groups (1-234-567), a física keeps its zeros: province, then two groups of four.
    m := regexp_match(t, '^(0?[0-9])[ -]([0-9]{1,4})[ -]([0-9]{1,4})$');
    IF m IS NOT NULL THEN
      k := right(m[1], 1) || lpad(m[2], 4, '0') || lpad(m[3], 4, '0');
    ELSIF k ~ '^0[0-9]{9}$' THEN
      k := substr(k, 2);
    END IF;
  ELSIF kind = 'passport' THEN
    k := CASE WHEN k ~ '^[A-Za-z0-9]+$' THEN upper(k) ELSE '' END;
  END IF;
  RETURN CASE WHEN k ~ CASE kind
      WHEN 'cedula_fisica' THEN '^[1-9][0-9]{8}$'
      WHEN 'cedula_juridica' THEN '^[1-9][0-9]{9}$'
      WHEN 'dimex' THEN '^[1-9][0-9]{10,11}$'
      WHEN 'nite' THEN '^[1-9][0-9]{9}$'
      ELSE '^[A-Z0-9]{3,20}$' END
    THEN k END;
END
$$;
-- A phone's line by SUTEL's numbering plan (docs/f2.md, F2-D2); customers_phone_line holds the same.
CREATE OR REPLACE FUNCTION app.phone_line(e164 text) RETURNS public.phone_line
  LANGUAGE sql IMMUTABLE SET search_path = ''
  AS $$ SELECT CASE WHEN e164 IS NULL THEN NULL
                    WHEN e164 ~ '^\+506[24]' THEN 'landline'
                    WHEN e164 ~ '^\+506[5-8]' THEN 'mobile'
                    ELSE 'unknown' END::public.phone_line $$;
-- The search's form of a text (R11): no accents, Ñ as N, lower-case words; as the owner, who may use extensions.
CREATE OR REPLACE FUNCTION app.search_key(input text) RETURNS text
  LANGUAGE sql IMMUTABLE SECURITY DEFINER SET search_path = ''
  AS $$ SELECT nullif(btrim(regexp_replace(
           lower(extensions.unaccent('extensions.unaccent'::regdictionary, input)), '[^a-z0-9]+', ' ', 'g')), '') $$;

-- Every member reads a customer's name; contacts only through app.customer_contacts(). Mechanics write nothing (R12).
GRANT SELECT (id, shop_id, kind, name, phone_line, has_whatsapp, landline_whatsapp, revision, updated_by, created_at, updated_at, erased_at)
  ON public.customers TO app_user;
GRANT INSERT (shop_id, kind, name, phone, landline_whatsapp, email, id_type, id_number, contact_name, contact_phone, notes)
  ON public.customers TO app_user;
GRANT UPDATE (kind, name, phone, landline_whatsapp, email, id_type, id_number, contact_name, contact_phone, notes, revision, erased_at)
  ON public.customers TO app_user;
GRANT SELECT ON public.vehicles TO app_user;
GRANT INSERT (shop_id, customer_id, plate, no_plate, type, make_id, make_other, model_id, model_other, year, color,
              vin, fuel, engine) ON public.vehicles TO app_user;
GRANT UPDATE (customer_id, plate, no_plate, type, make_id, make_other, model_id, model_other, year, color, vin, fuel,
              engine, revision) ON public.vehicles TO app_user;
GRANT SELECT ON public.vehicle_owners, public.customer_events, public.vehicle_makes, public.vehicle_models,
  public.vehicle_model_types TO app_user;

DROP POLICY IF EXISTS customers_members ON public.customers;
CREATE POLICY customers_members ON public.customers
  FOR SELECT TO app_user
  USING (shop_id = (SELECT app.shop_id()) AND (SELECT app.actor_role()) IS NOT NULL);
DROP POLICY IF EXISTS customers_writers_add ON public.customers;
CREATE POLICY customers_writers_add ON public.customers
  FOR INSERT TO app_user
  WITH CHECK (shop_id = (SELECT app.shop_id()) AND (SELECT app.actor_role()) IN ('owner', 'admin', 'reception'));
DROP POLICY IF EXISTS customers_writers_change ON public.customers;
CREATE POLICY customers_writers_change ON public.customers
  FOR UPDATE TO app_user
  USING (shop_id = (SELECT app.shop_id()) AND (SELECT app.actor_role()) IN ('owner', 'admin', 'reception'))
  WITH CHECK (shop_id = (SELECT app.shop_id()) AND (SELECT app.actor_role()) IN ('owner', 'admin', 'reception'));
DROP POLICY IF EXISTS vehicles_members ON public.vehicles;
CREATE POLICY vehicles_members ON public.vehicles
  FOR SELECT TO app_user
  USING (shop_id = (SELECT app.shop_id()) AND (SELECT app.actor_role()) IS NOT NULL);
DROP POLICY IF EXISTS vehicles_writers_add ON public.vehicles;
CREATE POLICY vehicles_writers_add ON public.vehicles
  FOR INSERT TO app_user
  WITH CHECK (shop_id = (SELECT app.shop_id()) AND (SELECT app.actor_role()) IN ('owner', 'admin', 'reception'));
DROP POLICY IF EXISTS vehicles_writers_change ON public.vehicles;
CREATE POLICY vehicles_writers_change ON public.vehicles
  FOR UPDATE TO app_user
  USING (shop_id = (SELECT app.shop_id()) AND (SELECT app.actor_role()) IN ('owner', 'admin', 'reception'))
  WITH CHECK (shop_id = (SELECT app.shop_id()) AND (SELECT app.actor_role()) IN ('owner', 'admin', 'reception'));
DROP POLICY IF EXISTS vehicle_owners_members ON public.vehicle_owners;
CREATE POLICY vehicle_owners_members ON public.vehicle_owners
  FOR SELECT TO app_user
  USING (shop_id = (SELECT app.shop_id()) AND (SELECT app.actor_role()) IS NOT NULL);
-- The trail, as the team's: owners and admins.
DROP POLICY IF EXISTS customer_events_managers ON public.customer_events;
CREATE POLICY customer_events_managers ON public.customer_events
  FOR SELECT TO app_user
  USING (shop_id = (SELECT app.shop_id()) AND (SELECT app.actor_role()) IN ('owner', 'admin'));
-- A person's own identification checks, for the server's count: written only by app.record_id_check.
GRANT SELECT (id, shop_id, profile_id, id_hash, created_at) ON public.customer_id_checks TO app_user;
DROP POLICY IF EXISTS customer_id_checks_own ON public.customer_id_checks;
CREATE POLICY customer_id_checks_own ON public.customer_id_checks
  FOR SELECT TO app_user
  USING (shop_id = (SELECT app.shop_id()) AND profile_id = (SELECT app.profile_id()));
-- From when a check is kept: Costa Rica's day, which its limit counts, or the last hour just past midnight (F2-K2).
CREATE OR REPLACE FUNCTION app.id_checks_from() RETURNS timestamptz
  LANGUAGE sql STABLE SET search_path = ''
  AS $$ SELECT least(now() - interval '1 hour', date_trunc('day', now(), 'America/Costa_Rica')) $$;
-- The daily job deletes those whose day ended.
GRANT SELECT (id, created_at), DELETE ON public.customer_id_checks TO app_job;
DROP POLICY IF EXISTS customer_id_checks_ended_read ON public.customer_id_checks;
CREATE POLICY customer_id_checks_ended_read ON public.customer_id_checks
  FOR SELECT TO app_job
  USING ((SELECT app.job_kind()) = 'id_check_retention' AND created_at < (SELECT app.id_checks_from()));
DROP POLICY IF EXISTS customer_id_checks_ended_delete ON public.customer_id_checks;
CREATE POLICY customer_id_checks_ended_delete ON public.customer_id_checks
  FOR DELETE TO app_job
  USING ((SELECT app.job_kind()) = 'id_check_retention' AND created_at < (SELECT app.id_checks_from()));
-- The catalog is everyone's and no shop's: read-only, changed by migrations and the deploy's load (F2-G3).
DROP POLICY IF EXISTS vehicle_makes_read ON public.vehicle_makes;
CREATE POLICY vehicle_makes_read ON public.vehicle_makes
  FOR SELECT TO app_user, app_catalog
  USING (true);
DROP POLICY IF EXISTS vehicle_models_read ON public.vehicle_models;
CREATE POLICY vehicle_models_read ON public.vehicle_models
  FOR SELECT TO app_user, app_catalog
  USING (true);
DROP POLICY IF EXISTS vehicle_model_types_read ON public.vehicle_model_types;
CREATE POLICY vehicle_model_types_read ON public.vehicle_model_types
  FOR SELECT TO app_user, app_catalog
  USING (true);
DROP POLICY IF EXISTS vehicle_catalog_state_read ON public.vehicle_catalog_state;
CREATE POLICY vehicle_catalog_state_read ON public.vehicle_catalog_state
  FOR SELECT TO app_catalog
  USING (true);
-- The server's cached lists (as app_catalog, docs/tenancy.md): the catalog and its version, no shop's row and no person.
GRANT SELECT (id, name) ON public.vehicle_makes TO app_catalog;
GRANT SELECT (id, make_id, name) ON public.vehicle_models TO app_catalog;
GRANT SELECT ON public.vehicle_model_types, public.vehicle_catalog_state TO app_catalog;

-- app_user's one way to a customer's contacts: owners and admins in full, reception at most the id's last 4 with 5 always hidden, never a mechanic.
CREATE OR REPLACE FUNCTION app.customer_contacts(ids uuid[])
  RETURNS TABLE (customer uuid, phone text, email text, id_type public.id_type, id_number text, id_last4 text,
                 contact_name text, contact_phone text, notes text)
  LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
  AS $$
DECLARE
  acting public.role := app.actor_role();
BEGIN
  IF acting IS NULL OR acting = 'mechanic' THEN
    RAISE EXCEPTION 'customer_contacts_not_allowed' USING ERRCODE = 'MB030';
  END IF;
  RETURN QUERY
    SELECT c.id, c.phone, c.email, c.id_type,
           CASE WHEN acting IN ('owner', 'admin') THEN c.id_number END,
           CASE WHEN char_length(c.id_number) > 5 THEN right(c.id_number, least(4, char_length(c.id_number) - 5)) END,
           c.contact_name, c.contact_phone, c.notes
    FROM public.customers c
    WHERE c.shop_id = app.shop_id() AND c.id = ANY (ids) AND c.erased_at IS NULL;
END
$$;
-- ID_CHECKS_PER_HOUR and ID_CHECKS_PER_DAY, the server's own (tests/db/customer-id-checks.test.ts keeps them equal).
CREATE OR REPLACE FUNCTION app.customer_id_checks_per_hour() RETURNS int
  LANGUAGE sql IMMUTABLE SET search_path = '' AS $$ SELECT 30 $$;
CREATE OR REPLACE FUNCTION app.customer_id_checks_per_day() RETURNS int
  LANGUAGE sql IMMUTABLE SET search_path = '' AS $$ SELECT 100 $$;
-- A check's hash, as idCheckHash in the server (tests/db/customer-id-checks.test.ts holds the two alike).
CREATE OR REPLACE FUNCTION app.id_check_hash(shop uuid, id_kind public.id_type, id_key text) RETURNS text
  LANGUAGE sql IMMUTABLE SET search_path = ''
  AS $$ SELECT encode(sha256(convert_to(shop::text || ':' || id_kind::text || ':' || id_key, 'UTF8')), 'hex') $$;
-- Reception's identifications checked, by hash, under the person's lock: a new one past either limit is refused (MB031).
CREATE OR REPLACE FUNCTION app.record_id_check(id_kind public.id_type, id_key text) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
  AS $$
DECLARE
  shop uuid := app.shop_id();
  who uuid := app.profile_id();
  h text;
BEGIN
  IF id_kind IS NULL OR id_key IS NULL OR shop IS NULL OR who IS NULL
     OR app.actor_role() IS DISTINCT FROM 'reception' THEN
    RETURN;
  END IF;
  h := app.id_check_hash(shop, id_kind, id_key);
  PERFORM pg_advisory_xact_lock(hashtext('customer_id_checks:' || shop::text || ':' || who::text));
  -- Up to 100 ended rows, anyone's, skipping those another check is sweeping: the counts below read only the day and the hour.
  WITH gone AS MATERIALIZED (
    SELECT x.id FROM public.customer_id_checks x WHERE x.created_at < app.id_checks_from()
    ORDER BY x.created_at, x.id LIMIT 100 FOR UPDATE SKIP LOCKED)
  DELETE FROM public.customer_id_checks c USING gone WHERE c.id = gone.id;
  IF EXISTS (SELECT 1 FROM public.customer_id_checks c
             WHERE c.shop_id = shop AND c.profile_id = who AND c.id_hash = h
               AND c.created_at >= app.id_checks_from()) THEN
    RETURN;
  END IF;
  IF (SELECT count(*) FROM public.customer_id_checks c
      WHERE c.shop_id = shop AND c.profile_id = who AND c.created_at > now() - interval '1 hour')
       >= app.customer_id_checks_per_hour()
     OR (SELECT count(*) FROM public.customer_id_checks c
         WHERE c.shop_id = shop AND c.profile_id = who AND c.created_at >= date_trunc('day', now(), 'America/Costa_Rica'))
       >= app.customer_id_checks_per_day() THEN
    RAISE EXCEPTION 'customer_id_check_limit' USING ERRCODE = 'MB031';
  END IF;
  INSERT INTO public.customer_id_checks (shop_id, profile_id, id_hash) VALUES (shop, who, h);
END
$$;
-- Who already has a phone or an identification in this shop, for «Usar ese cliente» (R2); same refusal.
CREATE OR REPLACE FUNCTION app.customer_conflicts(phone_input text, id_kind public.id_type, id_input text,
                                                  except_customer uuid)
  RETURNS TABLE (field text, customer uuid, name text)
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
  AS $$
DECLARE
  acting public.role := app.actor_role();
  p text := app.phone_e164(phone_input);
  n text := app.id_number_key(id_kind, id_input);
BEGIN
  IF acting IS NULL OR acting = 'mechanic' THEN
    RAISE EXCEPTION 'customer_contacts_not_allowed' USING ERRCODE = 'MB030';
  END IF;
  PERFORM app.record_id_check(id_kind, n);
  RETURN QUERY
    SELECT 'phone'::text, c.id, c.name FROM public.customers c
    WHERE p IS NOT NULL AND c.shop_id = app.shop_id() AND c.phone = p
      AND c.id IS DISTINCT FROM except_customer
    UNION ALL
    SELECT 'id_number'::text, c.id, c.name FROM public.customers c
    WHERE n IS NOT NULL AND c.shop_id = app.shop_id() AND c.id_type = id_kind AND c.id_number = n
      AND c.id IS DISTINCT FROM except_customer;
END
$$;

-- Who else in the shop has an email (F2-J5), for the roles that see contacts, the first saved first: two customers may share one, so the forms only say so.
CREATE OR REPLACE FUNCTION app.customer_email_twins(email_input text, except_customer uuid)
  RETURNS TABLE (customer uuid, name text)
  LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
  AS $$
DECLARE
  acting public.role := app.actor_role();
BEGIN
  IF acting IS NULL OR acting = 'mechanic' THEN
    RAISE EXCEPTION 'customer_contacts_not_allowed' USING ERRCODE = 'MB030';
  END IF;
  RETURN QUERY
    SELECT c.id, c.name FROM public.customers c
    WHERE c.shop_id = app.shop_id() AND c.email = lower(btrim(email_input, E' \t\r\n')) AND c.id IS DISTINCT FROM except_customer
    ORDER BY c.created_at, c.id;
END
$$;

-- The latest open order of a customer's (docs/f3.md, R8), received for them or of a vehicle that is theirs now: they are not erased until it leaves.
CREATE OR REPLACE FUNCTION app.open_order_of_customer(shop uuid, customer uuid) RETURNS uuid
  LANGUAGE sql STABLE SET search_path = ''
  AS $$
  SELECT o.id FROM (
    SELECT r.id, r.customer_id FROM public.receptions r WHERE r.shop_id = shop AND r.customer_id = customer
    UNION
    SELECT r.id, r.customer_id FROM public.vehicles v JOIN public.receptions r ON r.shop_id = v.shop_id AND r.vehicle_id = v.id
    WHERE v.shop_id = shop AND v.customer_id = customer) x
  JOIN public.work_orders o ON o.shop_id = shop AND o.reception_id = x.id
  JOIN public.customers c ON c.shop_id = shop AND c.id = x.customer_id
  WHERE o.state <> 'entregado' AND o.voided_at IS NULL AND c.erased_at IS NULL
  ORDER BY o.since DESC LIMIT 1
  $$;
-- OT-0142: an order as a refusal names it, by its reception's number.
CREATE OR REPLACE FUNCTION app.order_name(work_order uuid) RETURNS text
  LANGUAGE sql STABLE SET search_path = ''
  AS $$
  SELECT 'OT-' || lpad(r.number::text, greatest(4, length(r.number::text)), '0') FROM public.work_orders o
  JOIN public.receptions r ON r.shop_id = o.shop_id AND r.id = o.reception_id WHERE o.id = work_order
  $$;
-- As the caller: normalizes, dates, and lets only an owner erase; an erased customer never changes (amendment 3).
CREATE OR REPLACE FUNCTION app.customers_guard() RETURNS trigger
  LANGUAGE plpgsql SET search_path = ''
  AS $$
DECLARE
  in_shop uuid;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF OLD.erased_at IS NOT NULL THEN
      RAISE EXCEPTION 'customer_erased' USING ERRCODE = 'MB029';
    END IF;
    NEW.created_at := OLD.created_at;
    NEW.updated_at := now();
    IF NEW.erased_at IS NOT NULL THEN
      IF current_user = 'app_user' AND app.actor_role() IS DISTINCT FROM 'owner' THEN
        RAISE EXCEPTION 'customer_erase_not_allowed' USING ERRCODE = 'MB028';
      END IF;
      -- Never with a vehicle in the shop (docs/f3.md, R8): the row is held, so none is received meanwhile.
      in_shop := app.open_order_of_customer(OLD.shop_id, OLD.id);
      IF in_shop IS NOT NULL THEN
        RAISE EXCEPTION 'customer_in_shop' USING ERRCODE = 'MB063', DETAIL = app.order_name(in_shop);
      END IF;
      -- Every personal column goes; receptions' copies go in customers_log.
      NEW.erased_at := now();
      NEW.name := NULL;
      NEW.phone := NULL;
      NEW.phone_line := NULL;
      NEW.has_whatsapp := false;
      NEW.landline_whatsapp := false;
      NEW.email := NULL;
      NEW.id_type := NULL;
      NEW.id_number := NULL;
      NEW.contact_name := NULL;
      NEW.contact_phone := NULL;
      NEW.notes := NULL;
      NEW.search_name := NULL;
      NEW.search_phone := NULL;
      RETURN NEW;
    END IF;
  ELSE
    NEW.created_at := now();
    NEW.updated_at := now();
  END IF;
  NEW.phone := coalesce(app.phone_e164(NEW.phone), NEW.phone);
  -- The line is the phone's; only a landline's own mark offers its WhatsApp (F2-D2, F2-J2).
  NEW.phone_line := app.phone_line(NEW.phone);
  NEW.landline_whatsapp := coalesce(NEW.phone_line = 'landline', false) AND NEW.landline_whatsapp;
  NEW.has_whatsapp := coalesce(NEW.phone_line <> 'landline', false) OR NEW.landline_whatsapp;
  NEW.contact_phone := coalesce(app.phone_e164(NEW.contact_phone), NEW.contact_phone);
  NEW.id_number := coalesce(app.id_number_key(NEW.id_type, NEW.id_number), NEW.id_number);
  NEW.email := lower(btrim(NEW.email, E' \t\r\n'));
  -- What the edit form shows, changed: one more revision, and whose (F2-K2); from a page another save left behind, refused (MB051).
  IF TG_OP = 'UPDATE' THEN
    IF (NEW.kind, NEW.name, NEW.phone, NEW.landline_whatsapp, NEW.email, NEW.id_type, NEW.id_number, NEW.contact_name, NEW.contact_phone, NEW.notes)
       IS DISTINCT FROM (OLD.kind, OLD.name, OLD.phone, OLD.landline_whatsapp, OLD.email, OLD.id_type, OLD.id_number, OLD.contact_name, OLD.contact_phone, OLD.notes) THEN
      NEW.revision := app.next_revision(NEW.revision, OLD.revision);
      NEW.updated_by := app.profile_id();
    ELSE
      NEW.revision := OLD.revision;
    END IF;
  END IF;
  -- A new identification is reception's check: past the limit it is refused before its uniqueness can answer (MB031).
  IF TG_OP = 'INSERT' THEN
    PERFORM app.record_id_check(NEW.id_type, app.id_number_key(NEW.id_type, NEW.id_number));
  ELSIF (NEW.id_type, NEW.id_number) IS DISTINCT FROM (OLD.id_type, OLD.id_number) THEN
    PERFORM app.record_id_check(NEW.id_type, app.id_number_key(NEW.id_type, NEW.id_number));
  END IF;
  -- The search's copies (R11), whatever the write sent.
  NEW.search_name := app.search_key(NEW.name);
  NEW.search_phone := nullif(regexp_replace(NEW.phone, '[^0-9]', '', 'g'), '');
  RETURN NEW;
END
$$;
CREATE OR REPLACE TRIGGER customers_guard BEFORE INSERT OR UPDATE ON public.customers
  FOR EACH ROW EXECUTE FUNCTION app.customers_guard();

-- The trail: who created, changed (field names only) or erased a customer.
CREATE OR REPLACE FUNCTION app.customers_log() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
  AS $$
DECLARE
  changed text;
  ending text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.customer_events (shop_id, actor_id, action, customer_id)
    VALUES (NEW.shop_id, app.profile_id(), 'customer.created', NEW.id);
  ELSIF NEW.erased_at IS NOT NULL THEN
    -- By the owner, or by the daily job 30 days after its notice (R15, F2-K2).
    ending := CASE WHEN app.job_kind() = 'customer_retention' THEN 'customer.expired' ELSE 'customer.erased' END;
    INSERT INTO public.customer_events (shop_id, actor_id, action, customer_id)
    VALUES (NEW.shop_id, app.profile_id(), ending, NEW.id);
    -- Equipo's Historial keeps who and when, and nothing that says which customer (R16, F2-K): its lines that named them no longer do (F2-K2).
    INSERT INTO public.membership_events (shop_id, actor_id, action)
    VALUES (NEW.shop_id, app.profile_id(), ending);
    UPDATE public.membership_events e SET customer_id = NULL WHERE e.shop_id = NEW.shop_id AND e.customer_id = NEW.id;
    DELETE FROM public.customer_retention k WHERE k.shop_id = NEW.shop_id AND k.customer_id = NEW.id;
    -- Their links end at once (R10, F2-J), and their codes and sessions go (F2-J4).
    UPDATE public.reception_links l SET revoked_at = now()
    WHERE l.shop_id = NEW.shop_id AND l.revoked_at IS NULL
      AND l.reception_id IN (SELECT r.id FROM public.receptions r WHERE r.shop_id = NEW.shop_id AND r.customer_id = NEW.id);
    DELETE FROM public.link_codes k
    USING public.reception_links l JOIN public.receptions r ON r.shop_id = l.shop_id AND r.id = l.reception_id
    WHERE k.shop_id = NEW.shop_id AND l.shop_id = k.shop_id AND l.id = k.link_id AND r.customer_id = NEW.id;
    DELETE FROM public.link_sessions k
    USING public.reception_links l JOIN public.receptions r ON r.shop_id = l.shop_id AND r.id = l.reception_id
    WHERE k.shop_id = NEW.shop_id AND l.shop_id = k.shop_id AND l.id = k.link_id AND r.customer_id = NEW.id;
    -- Reception's check of their identification goes too, under any type the number fits: its hash is short enough to reverse (R12, F2-K).
    DELETE FROM public.customer_id_checks k
    USING unnest(enum_range(NULL::public.id_type)) t (typ)
    WHERE k.shop_id = NEW.shop_id AND k.id_hash = app.id_check_hash(NEW.shop_id, t.typ, app.id_number_key(t.typ, OLD.id_number));
    -- What the erasure takes out is queued with no one as queued_by: no member reads it, not even who erased (F2-J).
    PERFORM set_config('app.erasing', 'on', true);
    -- Their receptions' files no photo names (a send refused once Storage had them) queued now, as the daily sweep would (F2-I3); found by Storage's own index on the name.
    IF to_regclass('storage.objects') IS NOT NULL THEN
      INSERT INTO public.photo_deletions (path)
      SELECT o.name
      FROM public.receptions r
      JOIN storage.objects o ON o.bucket_id = 'reception-photos'
        AND o.name COLLATE "C" >= r.shop_id::text || '/' || r.id::text || '/'
        AND o.name COLLATE "C" < r.shop_id::text || '/' || r.id::text || '0'
      WHERE r.shop_id = NEW.shop_id
        AND (r.customer_id = NEW.id OR (r.status = 'draft' AND r.vehicle_id IN (
          SELECT v.id FROM public.vehicles v WHERE v.shop_id = NEW.shop_id AND v.customer_id = NEW.id)))
        AND NOT EXISTS (SELECT 1 FROM public.reception_photos p WHERE p.path = o.name)
        AND NOT EXISTS (SELECT 1 FROM public.reception_photos p WHERE p.thumb_path = o.name)
      ON CONFLICT DO NOTHING;
    END IF;
    -- Their drafts, and their vehicles' (a draft's owner is set at its next save), go; the rest keep no copy of them (amendment 3).
    DELETE FROM public.receptions r
    WHERE r.shop_id = NEW.shop_id AND r.status = 'draft'
      AND (r.customer_id = NEW.id OR r.vehicle_id IN (
        SELECT v.id FROM public.vehicles v WHERE v.shop_id = NEW.shop_id AND v.customer_id = NEW.id));
    -- Each received reception under 12 months old keeps its words, who accepted and their address, and its corrections' words, for the owner and the admin, until then (F2-I, F2-I2, F2-J4, R16).
    INSERT INTO public.reception_evidence (shop_id, reception_id, kept_until, reported, belongings, belongings_note, damages, accepted_by,
                                           accepted_email, photos_none_reason, corrections, order_texts)
    SELECT r.shop_id, r.id, r.received_at + interval '12 months', r.reported, r.belongings, r.belongings_note, r.damages, r.accepted_by,
           r.accepted_email, r.photos_none_reason,
           coalesce((SELECT jsonb_agg(jsonb_build_object('id', c.id, 'before', c.before, 'after', c.after) ORDER BY c.created_at, c.id)
                     FROM public.reception_corrections c
                     WHERE c.shop_id = r.shop_id AND c.reception_id = r.id AND c.part IN ('reported', 'damages', 'belongings')), '[]'),
           -- Who took the vehicle and why its order moved (docs/f3.md, R27).
           coalesce((SELECT jsonb_agg(jsonb_build_object('id', e.id, 'delivered_to', e.delivered_to, 'reason', e.reason) ORDER BY e.seq)
                     FROM public.work_orders o JOIN public.work_order_events e ON e.shop_id = o.shop_id AND e.order_id = o.id
                     WHERE o.shop_id = r.shop_id AND o.reception_id = r.id AND num_nonnulls(e.delivered_to, e.reason) > 0), '[]')
    FROM public.receptions r
    WHERE r.shop_id = NEW.shop_id AND r.customer_id = NEW.id AND r.status <> 'draft'
      AND r.received_at + interval '12 months' > now()
    ON CONFLICT DO NOTHING;
    -- The photos of one already 12 months old go now; the others stay for the owner and the admin until then (F2-I, R16).
    DELETE FROM public.reception_photos p
    WHERE p.shop_id = NEW.shop_id AND p.reception_id IN (
      SELECT r.id FROM public.receptions r
      WHERE r.shop_id = NEW.shop_id AND r.customer_id = NEW.id AND r.status <> 'draft'
        AND r.received_at + interval '12 months' <= now());
    PERFORM set_config('app.erasing', '', true);
    -- Their words go too, and who accepted for them; the chips, the marks, the mileage and the acceptance's facts stay (R16).
    UPDATE public.receptions r SET brought_by_name = NULL, brought_by_phone = NULL, customer_snapshot = NULL,
      reported = NULL, belongings_note = NULL, accepted_by = NULL, accepted_email = NULL, void_reason = NULL, photos_none_reason = NULL,
      belongings = app.without_key(r.belongings, 'text'), damages = app.without_key(r.damages, 'note')
    WHERE r.shop_id = NEW.shop_id AND r.customer_id = NEW.id;
    -- And from what its receptions' corrections changed (F2-H2): the same words, and the phones.
    UPDATE public.reception_corrections c
    SET before = app.correction_without_words(c.part, c.before), after = app.correction_without_words(c.part, c.after),
        phone_before = NULL, phone_after = NULL
    WHERE c.shop_id = NEW.shop_id
      AND c.reception_id IN (SELECT r.id FROM public.receptions r WHERE r.shop_id = NEW.shop_id AND r.customer_id = NEW.id);
    -- And from their orders' histories (docs/f3.md, R27): what happened, when and by whom stays.
    UPDATE public.work_order_events e SET delivered_to = NULL, reason = NULL
    FROM public.work_orders o JOIN public.receptions r ON r.shop_id = o.shop_id AND r.id = o.reception_id
    WHERE e.shop_id = NEW.shop_id AND o.shop_id = e.shop_id AND o.id = e.order_id AND r.customer_id = NEW.id
      AND num_nonnulls(e.delivered_to, e.reason) > 0;
  ELSE
    changed := concat_ws(',',
      CASE WHEN NEW.kind IS DISTINCT FROM OLD.kind THEN 'kind' END,
      CASE WHEN NEW.name IS DISTINCT FROM OLD.name THEN 'name' END,
      CASE WHEN NEW.phone IS DISTINCT FROM OLD.phone THEN 'phone' END,
      CASE WHEN NEW.has_whatsapp IS DISTINCT FROM OLD.has_whatsapp
                AND NEW.phone_line = 'landline' AND OLD.phone_line = 'landline' THEN 'has_whatsapp' END,
      CASE WHEN NEW.email IS DISTINCT FROM OLD.email THEN 'email' END,
      CASE WHEN (NEW.id_type, NEW.id_number) IS DISTINCT FROM (OLD.id_type, OLD.id_number) THEN 'id' END,
      CASE WHEN NEW.contact_name IS DISTINCT FROM OLD.contact_name THEN 'contact_name' END,
      CASE WHEN NEW.contact_phone IS DISTINCT FROM OLD.contact_phone THEN 'contact_phone' END,
      CASE WHEN NEW.notes IS DISTINCT FROM OLD.notes THEN 'notes' END);
    IF changed <> '' THEN
      INSERT INTO public.customer_events (shop_id, actor_id, action, customer_id, detail)
      VALUES (NEW.shop_id, app.profile_id(), 'customer.updated', NEW.id, changed);
    END IF;
    -- Their links' codes and sessions end with the address (F2-J5, F2-K): the one before, written again, brings none back. An ended code still counts in its link's limits.
    IF NEW.email IS DISTINCT FROM OLD.email THEN
      UPDATE public.link_codes k SET used_at = now()
      FROM public.reception_links l JOIN public.receptions r ON r.shop_id = l.shop_id AND r.id = l.reception_id
      WHERE k.shop_id = NEW.shop_id AND k.used_at IS NULL AND k.expires_at > now()
        AND l.shop_id = k.shop_id AND l.id = k.link_id AND r.customer_id = NEW.id;
      UPDATE public.link_sessions s SET ended_at = now()
      FROM public.reception_links l JOIN public.receptions r ON r.shop_id = l.shop_id AND r.id = l.reception_id
      WHERE s.shop_id = NEW.shop_id AND s.ended_at IS NULL AND l.shop_id = s.shop_id AND l.id = s.link_id AND r.customer_id = NEW.id;
    END IF;
  END IF;
  RETURN NULL;
END
$$;
CREATE OR REPLACE TRIGGER customers_log AFTER INSERT OR UPDATE ON public.customers
  FOR EACH ROW EXECUTE FUNCTION app.customers_log();

-- As the caller: normalizes, dates, holds the year by the database's clock, keeps a catalog make and model of the type, and gives no vehicle to an erased customer.
CREATE OR REPLACE FUNCTION app.vehicles_guard() RETURNS trigger
  LANGUAGE plpgsql SET search_path = ''
  AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.created_at := now();
  ELSE
    NEW.created_at := OLD.created_at;
  END IF;
  NEW.updated_at := now();
  NEW.plate := coalesce(app.plate_key(NEW.plate, NEW.no_plate), NEW.plate);
  NEW.vin := app.strip_separators(NEW.vin);
  -- ASCII only, as the server: upper() would make S of ſ, and the CHECK would take it.
  IF NEW.vin ~ '^[A-Za-z0-9]+$' THEN NEW.vin := upper(NEW.vin); END IF;
  -- What the edit form shows, changed: as a customer's (customers_guard); its owner is not in that form.
  IF TG_OP = 'UPDATE' THEN
    IF (NEW.plate, NEW.no_plate, NEW.type, NEW.make_id, NEW.make_other, NEW.model_id, NEW.model_other, NEW.year, NEW.color, NEW.vin, NEW.fuel, NEW.engine)
       IS DISTINCT FROM (OLD.plate, OLD.no_plate, OLD.type, OLD.make_id, OLD.make_other, OLD.model_id, OLD.model_other, OLD.year, OLD.color, OLD.vin, OLD.fuel, OLD.engine) THEN
      NEW.revision := app.next_revision(NEW.revision, OLD.revision);
      NEW.updated_by := app.profile_id();
    ELSE
      NEW.revision := OLD.revision;
    END IF;
  END IF;
  -- A catalog make has a model of the type, a catalog model is of it (F2-G3, MB032); each checked when it or the type changes.
  IF NEW.make_id IS NOT NULL
     AND (TG_OP = 'INSERT' OR NEW.type IS DISTINCT FROM OLD.type OR NEW.make_id IS DISTINCT FROM OLD.make_id)
     AND NOT EXISTS (SELECT 1 FROM public.vehicle_models d
                     JOIN public.vehicle_model_types t ON t.model_id = d.id
                     WHERE d.make_id = NEW.make_id AND t.type = NEW.type) THEN
    RAISE EXCEPTION 'vehicle_catalog_type' USING ERRCODE = 'MB032';
  END IF;
  IF NEW.model_id IS NOT NULL
     AND (TG_OP = 'INSERT' OR NEW.type IS DISTINCT FROM OLD.type OR NEW.model_id IS DISTINCT FROM OLD.model_id)
     AND NOT EXISTS (SELECT 1 FROM public.vehicle_model_types t
                     WHERE t.model_id = NEW.model_id AND t.type = NEW.type) THEN
    RAISE EXCEPTION 'vehicle_catalog_type' USING ERRCODE = 'MB032';
  END IF;
  -- The search's copies (R11): the plate in one piece, the make and model by their names.
  NEW.search_plate := replace(app.search_key(NEW.plate), ' ', '');
  NEW.search_car := app.search_key(concat_ws(' ',
    coalesce((SELECT m.name FROM public.vehicle_makes m WHERE m.id = NEW.make_id), NEW.make_other),
    coalesce((SELECT d.name FROM public.vehicle_models d WHERE d.id = NEW.model_id), NEW.model_other)));
  IF NEW.year > extract(year FROM app.cr_day(now()))::int + 1 THEN
    RAISE EXCEPTION 'vehicles_year' USING ERRCODE = 'check_violation', CONSTRAINT = 'vehicles_year';
  END IF;
  IF TG_OP = 'INSERT' OR NEW.customer_id IS DISTINCT FROM OLD.customer_id THEN
    -- An erasure under way is waited for, then read: a vehicle never lands on whoever is being erased (F2-K2).
    PERFORM 1 FROM public.customers c WHERE c.shop_id = NEW.shop_id AND c.id = NEW.customer_id FOR SHARE;
    IF EXISTS (SELECT 1 FROM public.customers c
               WHERE c.shop_id = NEW.shop_id AND c.id = NEW.customer_id AND c.erased_at IS NOT NULL) THEN
      RAISE EXCEPTION 'customer_erased' USING ERRCODE = 'MB029';
    END IF;
  END IF;
  RETURN NEW;
END
$$;
CREATE OR REPLACE TRIGGER vehicles_guard BEFORE INSERT OR UPDATE ON public.vehicles
  FOR EACH ROW EXECUTE FUNCTION app.vehicles_guard();

-- The owners' history (R7), the trail, and «Otra» or «Otro» counted for the catalog, with no shop or person.
CREATE OR REPLACE FUNCTION app.vehicles_log() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
  AS $$
DECLARE
  changed text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.vehicle_owners (shop_id, vehicle_id, customer_id, from_at)
    VALUES (NEW.shop_id, NEW.id, NEW.customer_id, now());
    INSERT INTO public.customer_events (shop_id, actor_id, action, customer_id, vehicle_id)
    VALUES (NEW.shop_id, app.profile_id(), 'vehicle.created', NEW.customer_id, NEW.id);
  ELSE
    IF NEW.customer_id IS DISTINCT FROM OLD.customer_id THEN
      UPDATE public.vehicle_owners SET to_at = now()
      WHERE shop_id = NEW.shop_id AND vehicle_id = NEW.id AND to_at IS NULL;
      INSERT INTO public.vehicle_owners (shop_id, vehicle_id, customer_id, from_at)
      VALUES (NEW.shop_id, NEW.id, NEW.customer_id, now());
      -- Each owner's trail gets its line, naming the other (F2-E).
      INSERT INTO public.customer_events (shop_id, actor_id, action, customer_id, vehicle_id, other_customer_id)
      VALUES (NEW.shop_id, app.profile_id(), 'vehicle.owner_left', OLD.customer_id, NEW.id, NEW.customer_id),
             (NEW.shop_id, app.profile_id(), 'vehicle.owner_changed', NEW.customer_id, NEW.id, OLD.customer_id);
    END IF;
    changed := concat_ws(',',
      CASE WHEN (NEW.plate, NEW.no_plate) IS DISTINCT FROM (OLD.plate, OLD.no_plate) THEN 'plate' END,
      CASE WHEN NEW.type IS DISTINCT FROM OLD.type THEN 'kind' END,
      CASE WHEN (NEW.make_id, NEW.make_other) IS DISTINCT FROM (OLD.make_id, OLD.make_other) THEN 'make' END,
      CASE WHEN (NEW.model_id, NEW.model_other) IS DISTINCT FROM (OLD.model_id, OLD.model_other) THEN 'model' END,
      CASE WHEN NEW.year IS DISTINCT FROM OLD.year THEN 'year' END,
      CASE WHEN NEW.color IS DISTINCT FROM OLD.color THEN 'color' END,
      CASE WHEN NEW.vin IS DISTINCT FROM OLD.vin THEN 'vin' END,
      CASE WHEN NEW.fuel IS DISTINCT FROM OLD.fuel THEN 'fuel' END,
      CASE WHEN NEW.engine IS DISTINCT FROM OLD.engine THEN 'engine' END);
    IF changed <> '' THEN
      INSERT INTO public.customer_events (shop_id, actor_id, action, customer_id, vehicle_id, detail)
      VALUES (NEW.shop_id, app.profile_id(), 'vehicle.updated', NEW.customer_id, NEW.id, changed);
    END IF;
  END IF;
  IF (NEW.make_other IS NOT NULL OR NEW.model_other IS NOT NULL)
     AND (TG_OP = 'INSERT' OR (NEW.type, NEW.make_id, NEW.make_other, NEW.model_other)
                              IS DISTINCT FROM (OLD.type, OLD.make_id, OLD.make_other, OLD.model_other)) THEN
    -- By type too (F2-G3), so Administración's view can show what each type lacks.
    INSERT INTO public.vehicle_catalog_misses (key, type, make_id, make_other, model_other)
    VALUES (concat_ws('|', NEW.type, coalesce(NEW.make_id, ''), lower(coalesce(NEW.make_other, '')),
                      lower(coalesce(NEW.model_other, ''))),
            NEW.type, NEW.make_id, NEW.make_other, NEW.model_other)
    ON CONFLICT (key) DO UPDATE SET seen = public.vehicle_catalog_misses.seen + 1, last_seen_at = now();
  END IF;
  RETURN NULL;
END
$$;
CREATE OR REPLACE TRIGGER vehicles_log AFTER INSERT OR UPDATE ON public.vehicles
  FOR EACH ROW EXECUTE FUNCTION app.vehicles_log();

-- Rows written before the search's copies get them from the guards; a row already right is left alone.
UPDATE public.customers c SET name = c.name
WHERE c.erased_at IS NULL
  AND (c.search_name IS DISTINCT FROM app.search_key(c.name)
       OR c.search_phone IS DISTINCT FROM nullif(regexp_replace(c.phone, '[^0-9]', '', 'g'), ''));
UPDATE public.vehicles v SET plate = v.plate
WHERE v.search_plate IS DISTINCT FROM replace(app.search_key(v.plate), ' ', '')
   OR v.search_car IS DISTINCT FROM app.search_key(concat_ws(' ',
        coalesce((SELECT m.name FROM public.vehicle_makes m WHERE m.id = v.make_id), v.make_other),
        coalesce((SELECT d.name FROM public.vehicle_models d WHERE d.id = v.model_id), v.model_other)));

-- Loaded now, pg_trgm's threshold is a setting the search may set without a superuser (docs/f2.md, "Search").
SELECT extensions.word_similarity('', '');

-- R11's one box, inside the current shop; why each tier, threshold and setting is so: docs/f2.md, "Search".
DROP FUNCTION IF EXISTS app.search_customers(text, boolean);
CREATE OR REPLACE FUNCTION app.search_customers(query text, by_phone boolean, by_id boolean DEFAULT true)
  RETURNS TABLE (customer uuid, kind public.customer_kind, name text, matched text, vehicle uuid, plate text,
                 no_plate boolean, score real)
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = '' SET pg_trgm.word_similarity_threshold = 0.5 SET plan_cache_mode = force_custom_plan
  AS $$
DECLARE
  shop uuid := app.shop_id();
  acting public.role := app.actor_role();
  words text := app.search_key(query);
  whole text := replace(words, ' ', '');
  digits text := CASE WHEN query ~ '^[0-9 +().-]+$'
                      THEN regexp_replace(regexp_replace(query, '[^0-9]', '', 'g'), '^00([0-9]{9,})$', '\1') END;
  short boolean := char_length(whole) < 3;
  ids public.id_type[] := '{}';
  typ public.id_type;
  k text;
  checked text;
BEGIN
  IF char_length(query) > 120 THEN
    RAISE EXCEPTION 'invalid_input' USING ERRCODE = 'MB012';
  END IF;
  IF shop IS NULL OR acting IS NULL OR whole IS NULL THEN RETURN; END IF;
  -- An identification only when the person asked for it (F2-F3): Enter or «Buscar», never while typing.
  IF by_id IS NOT TRUE THEN
    NULL;
  ELSIF by_phone AND acting IN ('owner', 'admin') THEN
    ids := enum_range(NULL::public.id_type);
  ELSIF by_phone AND acting = 'reception' AND app.phone_e164(query) IS NULL THEN
    -- Reception's are its checks (F2-D2): a whole number (a física's leading zero too), or a física's short groups, completed, is one.
    FOREACH typ IN ARRAY ARRAY['cedula_fisica', 'cedula_juridica', 'dimex', 'nite']::public.id_type[] LOOP
      k := app.id_number_key(typ, query);
      CONTINUE WHEN k IS NULL OR (regexp_replace(query, '[^0-9]', '', 'g') NOT IN (k, '0' || k)
        AND NOT (typ = 'cedula_fisica'
                 AND btrim(query, E' \t\r\n' || chr(160)) ~ '^(0?[0-9])[ -]([0-9]{1,4})[ -]([0-9]{1,4})$'));
      IF checked IS NULL THEN
        BEGIN
          PERFORM app.record_id_check(typ, k);
          checked := k;
        EXCEPTION WHEN SQLSTATE 'MB031' THEN
          EXIT;
        END;
      END IF;
      ids := ids || typ;
    END LOOP;
  END IF;
  RETURN QUERY
    WITH hits AS (
      SELECT v.customer_id AS who, 1 AS tier, CASE WHEN v.search_plate = whole THEN 1 ELSE 0.9 END::real AS s,
             'plate'::text AS how, v.id AS car
      FROM public.vehicles v
      WHERE v.shop_id = shop AND v.search_plate LIKE whole || '%'
      UNION ALL
      SELECT c.id, 2, 1::real, 'phone', NULL::uuid
      FROM public.customers c
      WHERE by_phone AND acting <> 'mechanic' AND char_length(digits) >= 3
        AND c.shop_id = shop AND c.search_phone LIKE '%' || digits
      UNION ALL
      -- A whole identification, read as each type allowed above would store it.
      SELECT c.id, 2, 1::real, 'id', NULL::uuid
      FROM unnest(ids) AS t(kind)
      JOIN public.customers c ON c.shop_id = shop AND c.id_type = t.kind
                             AND c.id_number = app.id_number_key(t.kind, query)
      UNION ALL
      SELECT c.id, 3, CASE WHEN short THEN 1 ELSE extensions.word_similarity(words, c.search_name) END::real,
             'name', NULL::uuid
      FROM public.customers c
      WHERE c.shop_id = shop
        AND CASE WHEN short THEN ' ' || c.search_name LIKE '% ' || words || '%'
                 ELSE words OPERATOR(extensions.<%) c.search_name END
      UNION ALL
      SELECT v.customer_id, 4, CASE WHEN short THEN 1 ELSE extensions.word_similarity(words, v.search_car) END::real,
             'vehicle', v.id
      FROM public.vehicles v
      WHERE v.shop_id = shop
        AND CASE WHEN short THEN ' ' || v.search_car LIKE '% ' || words || '%'
                 ELSE words OPERATOR(extensions.<%) v.search_car END
    ), best AS (
      SELECT DISTINCT ON (h.who) h.* FROM hits h ORDER BY h.who, h.tier, h.s DESC, h.car
    )
    SELECT c.id, c.kind, c.name, b.how, b.car, v.plate, v.no_plate, b.s
    FROM best b
    JOIN public.customers c ON c.id = b.who AND c.shop_id = shop AND c.erased_at IS NULL
    LEFT JOIN public.vehicles v ON v.id = b.car AND v.shop_id = shop
    ORDER BY b.tier, b.s DESC, c.name, c.id
    LIMIT 20;
END
$$;

-- 17. Accounts: an Auth user and its profile, never one without the other (docs/tenancy.md, "Accounts").

-- A profile's link to its Auth user, after RLS let the row in: the link's foreign key refuses a profile with none.
CREATE OR REPLACE FUNCTION app.profiles_link() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
  AS $$
BEGIN
  INSERT INTO app.accounts (id) VALUES (NEW.id) ON CONFLICT (id) DO NOTHING;
  RETURN NULL;
END
$$;
CREATE OR REPLACE TRIGGER profiles_link AFTER INSERT OR UPDATE OF id ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION app.profiles_link();
-- A profile made between the migration and this trigger gets its link now.
INSERT INTO app.accounts (id)
SELECT p.id FROM public.profiles p WHERE EXISTS (SELECT 1 FROM auth.users u WHERE u.id = p.id)
ON CONFLICT (id) DO NOTHING;
-- A profile whose Auth user went while these triggers were missing (a failed deploy's window) stops the run.
DO $$
DECLARE
  lone integer;
BEGIN
  SELECT count(*) INTO lone FROM public.profiles p WHERE NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = p.id);
  IF lone > 0 THEN
    RAISE EXCEPTION 'bootstrap: % profile(s) have no Auth user. Find them with docs/deploy.md''s orphan query (§5, "F2-C''s database changes"), clean them as it says, then deploy again; nothing was applied.', lone;
  END IF;
END
$$;

-- A profile takes its Auth user with it, and Auth's log of it.
CREATE OR REPLACE FUNCTION app.profiles_account() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
  AS $$
BEGIN
  PERFORM app.forget_auth_log(OLD.id, COALESCE(
    (SELECT lower(btrim(u.email)) FROM auth.users u WHERE u.id = OLD.id), lower(btrim(OLD.email))));
  DELETE FROM auth.users u WHERE u.id = OLD.id;
  RETURN NULL;
END
$$;
CREATE OR REPLACE TRIGGER profiles_account AFTER DELETE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION app.profiles_account();

-- An Auth user takes its profile, through its link; as the owner, so the memberships' guard never runs as Auth's role.
CREATE OR REPLACE FUNCTION app.accounts_profile() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
  AS $$
BEGIN
  DELETE FROM public.profiles p WHERE p.id = OLD.id;
  RETURN NULL;
END
$$;
CREATE OR REPLACE TRIGGER accounts_profile AFTER DELETE ON app.accounts
  FOR EACH ROW EXECUTE FUNCTION app.accounts_profile();

-- Deleting an account by hand, for the database's owner only (Supabase's SQL editor, docs/deploy.md §5).
CREATE OR REPLACE FUNCTION app.delete_account(address text) RETURNS text
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
  AS $$
DECLARE
  wanted text := lower(btrim(address));
  found uuid[];
  person uuid;
  sole text;
  left_shops integer;
  had_profile integer;
BEGIN
  SELECT array_agg(DISTINCT a.id) INTO found FROM (
    SELECT u.id FROM auth.users u WHERE lower(btrim(u.email)) = wanted
    UNION SELECT p.id FROM public.profiles p WHERE lower(btrim(p.email)) = wanted) a;
  IF found IS NULL THEN
    RAISE EXCEPTION 'delete_account: no account has the address %; nothing was deleted.', wanted
      USING ERRCODE = 'no_data_found';
  END IF;
  IF cardinality(found) > 1 THEN
    RAISE EXCEPTION 'delete_account: % accounts have the address % (%); nothing was deleted.',
      cardinality(found), wanted, array_to_string(found, ', ') USING ERRCODE = 'too_many_rows';
  END IF;
  person := found[1];
  -- Its shops' rows first, in one order, as every membership change holds them.
  PERFORM 1 FROM public.shops s
  WHERE s.id IN (SELECT m.shop_id FROM public.memberships m WHERE m.profile_id = person)
  ORDER BY s.id FOR UPDATE;
  SELECT string_agg(format('«%s» (%s)', s.name, s.id), ', ' ORDER BY s.name) INTO sole
  FROM public.memberships m JOIN public.shops s ON s.id = m.shop_id
  WHERE m.profile_id = person AND m.role = 'owner'
    AND NOT EXISTS (SELECT 1 FROM public.memberships o
                    WHERE o.shop_id = m.shop_id AND o.role = 'owner' AND o.profile_id <> person);
  IF sole IS NOT NULL THEN
    RAISE EXCEPTION 'delete_account: % is the only owner of %. Make another member an owner first (Ajustes, Equipo), then run this again; nothing was deleted.',
      wanted, sole USING ERRCODE = 'MB001';
  END IF;
  -- As any member who goes: the guard holds each shop's owner, the trail records member.removed.
  DELETE FROM public.memberships m WHERE m.profile_id = person;
  GET DIAGNOSTICS left_shops = ROW_COUNT;
  DELETE FROM public.profiles p WHERE p.id = person;
  GET DIAGNOSTICS had_profile = ROW_COUNT;
  -- An account with only its address: no profile's trigger to take the Auth half.
  IF had_profile = 0 THEN
    PERFORM app.forget_auth_log(person, wanted);
    DELETE FROM auth.users u WHERE u.id = person;
  END IF;
  RETURN format('deleted %s (%s): its Auth user%s, %s membership%s', wanted, person,
    CASE WHEN had_profile > 0 THEN ' and its profile' ELSE '' END, left_shops,
    CASE WHEN left_shops = 1 THEN '' ELSE 's' END);
END
$$;

-- 18. Receptions (as app_user, docs/f2.md, F2-F): drafts saved step by step; the guard holds the owner, the number and the copies.

-- Owners, admins and reception write drafts and read every reception, a mechanic received ones only (R12); a contact, the phone of whoever brought it in or the address a link's code went to, only through app.reception_contacts().
REVOKE SELECT ON public.receptions FROM app_user;
GRANT SELECT (id, shop_id, number, status, step, revision, vehicle_id, customer_id, brought_by_name, reported, odometer_km,
              odometer_unreadable, fuel, fuel_unreadable, damage_drawing, damages, belongings, belongings_note, received_at, plate_snapshot, customer_snapshot,
              promised_at, accepted_via, accepted_by, accepted_staff_id, accepted_at, terms_version, terms_text, notice_version,
              voided_at, voided_by, void_reason, photos_none_reason, created_by, created_at, updated_at, updated_by)
  ON public.receptions TO app_user;
GRANT INSERT (shop_id, vehicle_id) ON public.receptions TO app_user;
-- Receiving (F2-H) writes the status, who accepted, the text and whether the link will (F2-J3), voiding (F2-H2) the reason, the estimated date its own statement; which member and when are the guard's.
GRANT UPDATE (step, brought_by_name, brought_by_phone, reported, odometer_km, odometer_unreadable, fuel, fuel_unreadable,
              damages, belongings, belongings_note, photos_none_reason,
              status, promised_at, accepted_via, accepted_by, terms_version, terms_text, notice_version, void_reason)
  ON public.receptions TO app_user;
GRANT DELETE ON public.receptions TO app_user;
GRANT SELECT ON public.shop_counters TO app_user;

DROP POLICY IF EXISTS receptions_members ON public.receptions;
CREATE POLICY receptions_members ON public.receptions
  FOR SELECT TO app_user
  USING (shop_id = (SELECT app.shop_id())
         AND ((SELECT app.actor_role()) IN ('owner', 'admin', 'reception')
              OR ((SELECT app.actor_role()) = 'mechanic' AND status <> 'draft')));
DROP POLICY IF EXISTS receptions_writers_add ON public.receptions;
CREATE POLICY receptions_writers_add ON public.receptions
  FOR INSERT TO app_user
  WITH CHECK (shop_id = (SELECT app.shop_id()) AND (SELECT app.actor_role()) IN ('owner', 'admin', 'reception')
              AND status = 'draft');
DROP POLICY IF EXISTS receptions_writers_change ON public.receptions;
-- A draft is saved or received (F2-H); a received one only by a statement that says it corrects or voids it, or sets its estimated date (F2-J3), the guard holding who and until when (F2-H2, R12).
CREATE POLICY receptions_writers_change ON public.receptions
  FOR UPDATE TO app_user
  USING (shop_id = (SELECT app.shop_id()) AND (SELECT app.actor_role()) IN ('owner', 'admin', 'reception')
         AND (status = 'draft' OR (SELECT current_setting('app.correcting', true)) = 'on'
              OR (SELECT current_setting('app.estimating', true)) = 'on'))
  WITH CHECK (shop_id = (SELECT app.shop_id()) AND (SELECT app.actor_role()) IN ('owner', 'admin', 'reception'));
DROP POLICY IF EXISTS receptions_writers_discard ON public.receptions;
CREATE POLICY receptions_writers_discard ON public.receptions
  FOR DELETE TO app_user
  USING (shop_id = (SELECT app.shop_id()) AND (SELECT app.actor_role()) IN ('owner', 'admin', 'reception')
         AND status = 'draft');
-- What each correction changed (F2-H2): every member reads it, as the reception; its phones only through app.correction_contacts(); the log alone writes it.
GRANT SELECT (id, shop_id, reception_id, actor_id, created_at, part, before, after) ON public.reception_corrections TO app_user;
DROP POLICY IF EXISTS reception_corrections_members ON public.reception_corrections;
CREATE POLICY reception_corrections_members ON public.reception_corrections
  FOR SELECT TO app_user
  USING (shop_id = (SELECT app.shop_id()) AND (SELECT app.actor_role()) IS NOT NULL);
-- Each estimated date set (F2-J3): every member reads the reception's history; the log alone writes it.
GRANT SELECT (id, shop_id, reception_id, actor_id, created_at, estimated_at) ON public.reception_estimates TO app_user;
DROP POLICY IF EXISTS reception_estimates_members ON public.reception_estimates;
CREATE POLICY reception_estimates_members ON public.reception_estimates
  FOR SELECT TO app_user
  USING (shop_id = (SELECT app.shop_id()) AND (SELECT app.actor_role()) IS NOT NULL);
-- An erased customer's reception's words (F2-I, R16): the owner and the admin read them until they are 12 months old; the erasure alone writes them.
GRANT SELECT (shop_id, reception_id, created_at, kept_until, reported, belongings, belongings_note, damages, accepted_by,
              accepted_email, photos_none_reason, corrections, order_texts)
  ON public.reception_evidence TO app_user;
DROP POLICY IF EXISTS reception_evidence_managers ON public.reception_evidence;
CREATE POLICY reception_evidence_managers ON public.reception_evidence
  FOR SELECT TO app_user
  USING (shop_id = (SELECT app.shop_id()) AND (SELECT app.actor_role()) IN ('owner', 'admin') AND kept_until > now());
DROP POLICY IF EXISTS shop_counters_members ON public.shop_counters;
CREATE POLICY shop_counters_members ON public.shop_counters
  FOR SELECT TO app_user
  USING (shop_id = (SELECT app.shop_id()) AND (SELECT app.actor_role()) IS NOT NULL);

-- Drafts untouched for 7 days (docs/f2.md, F2-F): the daily job deletes them, and the trail says they expired.
GRANT SELECT (id, status, updated_at), DELETE ON public.receptions TO app_job;
DROP POLICY IF EXISTS receptions_stale_read ON public.receptions;
CREATE POLICY receptions_stale_read ON public.receptions
  FOR SELECT TO app_job
  USING ((SELECT app.job_kind()) = 'reception_drafts' AND status = 'draft' AND updated_at < now() - interval '7 days');
DROP POLICY IF EXISTS receptions_stale_delete ON public.receptions;
CREATE POLICY receptions_stale_delete ON public.receptions
  FOR DELETE TO app_job
  USING ((SELECT app.job_kind()) = 'reception_drafts' AND status = 'draft' AND updated_at < now() - interval '7 days');

-- Evidence 12 months old (F2-I, R16): the daily job deletes it.
GRANT SELECT (shop_id, reception_id, kept_until), DELETE ON public.reception_evidence TO app_job;
DROP POLICY IF EXISTS reception_evidence_due_read ON public.reception_evidence;
CREATE POLICY reception_evidence_due_read ON public.reception_evidence
  FOR SELECT TO app_job
  USING ((SELECT app.job_kind()) = 'reception_evidence' AND kept_until <= now());
DROP POLICY IF EXISTS reception_evidence_due_delete ON public.reception_evidence;
CREATE POLICY reception_evidence_due_delete ON public.reception_evidence
  FOR DELETE TO app_job
  USING ((SELECT app.job_kind()) = 'reception_evidence' AND kept_until <= now());

-- Step 7's photos (docs/f2.md, R9, F2-I): who sees a reception's photos, as its role and its customer's erasure say (R12, R16).
CREATE OR REPLACE FUNCTION app.photo_visible(shop uuid, reception uuid, acting public.role) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  AS $$
  SELECT acting IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.receptions r JOIN public.customers c ON c.shop_id = r.shop_id AND c.id = r.customer_id
    WHERE r.shop_id = shop AND r.id = reception
      AND CASE WHEN r.status = 'draft' THEN acting IN ('owner', 'admin', 'reception')
               WHEN c.erased_at IS NULL THEN true
               ELSE acting IN ('owner', 'admin')
                    AND EXISTS (SELECT 1 FROM public.reception_evidence e
                                WHERE e.shop_id = shop AND e.reception_id = reception AND e.kept_until > now())
          END)
$$;
-- The policy's way to it: the request's own shop and role only.
CREATE OR REPLACE FUNCTION app.photo_seen(shop uuid, reception uuid) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  AS $$ SELECT shop = app.shop_id() AND app.photo_visible(shop, reception, app.actor_role()) $$;
-- Every member reads the photos it may see; who receives adds them, and takes a draft's out; the server writes the row once Storage has the files.
GRANT SELECT ON public.reception_photos TO app_user;
GRANT INSERT (shop_id, id, reception_id, slot, zone, caption, path, thumb_path, bytes, width, height)
  ON public.reception_photos TO app_user;
GRANT DELETE ON public.reception_photos TO app_user;
DROP POLICY IF EXISTS reception_photos_members ON public.reception_photos;
CREATE POLICY reception_photos_members ON public.reception_photos
  FOR SELECT TO app_user
  USING (shop_id = (SELECT app.shop_id()) AND app.photo_seen(shop_id, reception_id));
DROP POLICY IF EXISTS reception_photos_writers_add ON public.reception_photos;
CREATE POLICY reception_photos_writers_add ON public.reception_photos
  FOR INSERT TO app_user
  WITH CHECK (shop_id = (SELECT app.shop_id()) AND (SELECT app.actor_role()) IN ('owner', 'admin', 'reception'));
DROP POLICY IF EXISTS reception_photos_writers_remove ON public.reception_photos;
CREATE POLICY reception_photos_writers_remove ON public.reception_photos
  FOR DELETE TO app_user
  USING (shop_id = (SELECT app.shop_id()) AND (SELECT app.actor_role()) IN ('owner', 'admin', 'reception'));

-- One writer at a time per reception: each takes it before any row, so a draft's saves, receiving and its photos never miss nor wait on each other in a circle.
CREATE OR REPLACE FUNCTION app.hold_reception(reception uuid) RETURNS void
  LANGUAGE sql SET search_path = ''
  AS $$ SELECT pg_advisory_xact_lock(hashtext('reception:' || reception::text)) $$;

-- A photo the customer saw (its reception received or voided) goes only with its reception or its shop, or 12 months after it was received once its customer is erased (R16); another shop's says nothing.
CREATE OR REPLACE FUNCTION app.photo_kept(shop uuid, reception uuid) RETURNS boolean
  LANGUAGE sql SECURITY DEFINER SET search_path = ''
  AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.shops s
    JOIN public.receptions r ON r.shop_id = s.id
    LEFT JOIN public.customers c ON c.shop_id = r.shop_id AND c.id = r.customer_id
    WHERE s.id = shop AND r.id = reception AND r.status <> 'draft'
      AND (app.shop_id() IS NULL OR s.id = app.shop_id())
      AND (c.erased_at IS NULL OR r.received_at + interval '12 months' > now()))
  $$;

-- As the caller: the database's time and who; a draft without its «none», or a correction of a received one (R12); a marked damage's; four extra ones.
CREATE OR REPLACE FUNCTION app.reception_photos_guard() RETURNS trigger
  LANGUAGE plpgsql SET search_path = ''
  AS $$
DECLARE
  r record;
  acting public.role := app.actor_role();
BEGIN
  IF TG_OP = 'DELETE' THEN
    -- The server holds it already (app.hold_reception); a writer that does not still waits for a receiving in flight.
    IF pg_trigger_depth() = 1 THEN
      PERFORM app.hold_reception(OLD.reception_id);
    END IF;
    -- At any depth, from any writer: a photo the customer saw stays until R16's end (F2-J).
    IF app.photo_kept(OLD.shop_id, OLD.reception_id) THEN
      RAISE EXCEPTION 'reception_photo_kept' USING ERRCODE = 'MB044';
    END IF;
    RETURN OLD;
  END IF;
  NEW.created_by := app.profile_id();
  NEW.created_at := now();
  NEW.seen := false;
  NEW.caption := nullif(btrim(NEW.caption, E' \t\r\n'), '');
  -- One send at a time per reception, so the extra ones' count sees every one before it.
  PERFORM app.hold_reception(NEW.reception_id);
  SELECT x.status, x.received_at, x.damages, x.photos_none_reason, c.erased_at IS NOT NULL AS erased INTO r
  FROM public.receptions x JOIN public.customers c ON c.shop_id = x.shop_id AND c.id = x.customer_id
  WHERE x.shop_id = NEW.shop_id AND x.id = NEW.reception_id;
  IF NOT FOUND THEN
    RETURN NEW;
  END IF;
  IF r.erased THEN
    RAISE EXCEPTION 'customer_erased' USING ERRCODE = 'MB029';
  END IF;
  IF r.status = 'voided' OR (r.status = 'received' AND acting = 'reception' AND app.cr_day(r.received_at) <> app.cr_day(now())) THEN
    RAISE EXCEPTION 'reception_correction_not_allowed' USING ERRCODE = 'MB036';
  END IF;
  -- A correction only adds (R9): one more photo, never a slot's or a damage's the customer accepted without.
  IF r.status = 'received' AND NEW.slot <> 'extra' THEN
    RAISE EXCEPTION 'reception_correction_not_allowed' USING ERRCODE = 'MB036';
  END IF;
  IF r.status = 'draft' AND r.photos_none_reason IS NOT NULL THEN
    RAISE EXCEPTION 'reception_photos_both' USING ERRCODE = 'MB042';
  END IF;
  IF NEW.slot = 'damage' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(coalesce(r.damages, '[]'::jsonb)) AS m
                                         WHERE m ->> 'zone' = NEW.zone) THEN
    RAISE EXCEPTION 'reception_photo_zone' USING ERRCODE = 'check_violation', CONSTRAINT = 'reception_photos_zone';
  END IF;
  IF NEW.slot = 'extra' AND (SELECT count(*) FROM public.reception_photos p
                             WHERE p.shop_id = NEW.shop_id AND p.reception_id = NEW.reception_id AND p.slot = 'extra') >= 4 THEN
    RAISE EXCEPTION 'reception_photos_full' USING ERRCODE = 'MB043';
  END IF;
  -- Every extra says what it shows (R9, F2-I2's second PR).
  IF NEW.slot = 'extra' AND NEW.caption IS NULL THEN
    RAISE EXCEPTION 'reception_photo_caption_missing' USING ERRCODE = 'MB045';
  END IF;
  RETURN NEW;
END
$$;
CREATE OR REPLACE TRIGGER reception_photos_guard BEFORE INSERT OR DELETE ON public.reception_photos
  FOR EACH ROW EXECUTE FUNCTION app.reception_photos_guard();

-- A photo's row gone: its files wait in photo_deletions for Storage's API, which alone deletes an object (no statement may); who took it out deletes them at once (F2-I2), an erasure's only the server's key does (F2-J, F2-K).
CREATE OR REPLACE FUNCTION app.reception_photos_gone() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
  AS $$
DECLARE
  who uuid := CASE WHEN current_setting('app.erasing', true) = 'on' THEN NULL ELSE app.profile_id() END;
BEGIN
  INSERT INTO public.photo_deletions (path, queued_by) VALUES (OLD.path, who), (OLD.thumb_path, who)
  ON CONFLICT DO NOTHING;
  RETURN NULL;
END
$$;
CREATE OR REPLACE TRIGGER reception_photos_gone AFTER DELETE ON public.reception_photos
  FOR EACH ROW EXECUTE FUNCTION app.reception_photos_gone();

-- The evidence's end takes the reception's photos with it (R16).
CREATE OR REPLACE FUNCTION app.reception_evidence_gone() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
  AS $$
BEGIN
  DELETE FROM public.reception_photos p WHERE p.shop_id = OLD.shop_id AND p.reception_id = OLD.reception_id;
  RETURN NULL;
END
$$;
CREATE OR REPLACE TRIGGER reception_evidence_gone AFTER DELETE ON public.reception_evidence
  FOR EACH ROW EXECUTE FUNCTION app.reception_evidence_gone();

-- Files no photo names after a day (a send refused once Storage had them, or a file sent to Storage alone) join the queue (R15).
CREATE OR REPLACE FUNCTION app.queue_stray_photo_files() RETURNS integer
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
  AS $$
DECLARE
  queued integer;
BEGIN
  IF app.job_kind() IS DISTINCT FROM 'photo_deletions' OR to_regclass('storage.objects') IS NULL THEN
    RETURN 0;
  END IF;
  INSERT INTO public.photo_deletions (path)
  SELECT o.name FROM storage.objects o
  WHERE o.bucket_id = 'reception-photos' AND o.created_at < now() - interval '1 day'
    AND NOT EXISTS (SELECT 1 FROM public.reception_photos p WHERE p.path = o.name)
    AND NOT EXISTS (SELECT 1 FROM public.reception_photos p WHERE p.thumb_path = o.name)
  ORDER BY o.created_at
  LIMIT 1000
  ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS queued = ROW_COUNT;
  RETURN queued;
END
$$;

-- The files' queue: its daily job (and the server, through it) reads the paths and deletes them once Storage has.
GRANT SELECT, DELETE ON public.photo_deletions TO app_job;
DROP POLICY IF EXISTS photo_deletions_job_read ON public.photo_deletions;
CREATE POLICY photo_deletions_job_read ON public.photo_deletions
  FOR SELECT TO app_job
  USING ((SELECT app.job_kind()) = 'photo_deletions');
DROP POLICY IF EXISTS photo_deletions_job_delete ON public.photo_deletions;
CREATE POLICY photo_deletions_job_delete ON public.photo_deletions
  FOR DELETE TO app_job
  USING ((SELECT app.job_kind()) = 'photo_deletions');

-- A photo file's shop and reception, by its name: <send>/photo.jpg and thumb.jpg (F2-I2), or a flat <send>.jpg and -t.jpg sent before.
CREATE OR REPLACE FUNCTION app.photo_file_parts(name text) RETURNS text[]
  LANGUAGE sql IMMUTABLE SET search_path = ''
  AS $$
  SELECT regexp_match(name, '^(' || r || ')/(' || r || ')/' || r || '(/photo\.jpg|/thumb\.jpg|\.jpg|-t\.jpg)$')
  FROM (SELECT '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}' AS r) AS id
  $$;

-- Storage's own check, as the JWT's role: a file of a draft of the person's shop from a role that receives, or of a received one it may correct; read where its photo is seen.
CREATE OR REPLACE FUNCTION app.photo_file_allowed(name text, op text) RETURNS boolean
  LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
  AS $$
DECLARE
  id_re constant text := '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
  sub text := coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''),
                       nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub');
  parts text[] := app.photo_file_parts(name);
  acting public.role;
  r record;
BEGIN
  IF sub IS NULL OR sub !~ ('^' || id_re || '$') OR parts IS NULL THEN
    RETURN false;
  END IF;
  SELECT m.role INTO acting FROM public.memberships m WHERE m.shop_id = parts[1]::uuid AND m.profile_id = sub::uuid;
  IF acting IS NULL THEN
    RETURN false;
  END IF;
  IF op = 'read' THEN
    RETURN EXISTS (SELECT 1 FROM public.reception_photos p
                   WHERE p.shop_id = parts[1]::uuid AND p.reception_id = parts[2]::uuid AND name IN (p.path, p.thumb_path))
           AND app.photo_visible(parts[1]::uuid, parts[2]::uuid, acting);
  END IF;
  SELECT x.status, x.received_at, c.erased_at IS NOT NULL AS erased INTO r
  FROM public.receptions x JOIN public.customers c ON c.shop_id = x.shop_id AND c.id = x.customer_id
  WHERE x.shop_id = parts[1]::uuid AND x.id = parts[2]::uuid;
  RETURN op = 'write' AND FOUND AND NOT r.erased AND acting IN ('owner', 'admin', 'reception')
         AND (r.status = 'draft'
              OR (r.status = 'received' AND (acting <> 'reception' OR app.cr_day(r.received_at) = app.cr_day(now()))));
END
$$;

-- A file no photo names, for a member who receives (F2-I2): who queued it (took its photo out), or who sent one never queued (a refused send); Storage reads it to delete it.
CREATE OR REPLACE FUNCTION app.photo_file_gone(name text, sender text) RETURNS boolean
  LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
  AS $$
DECLARE
  sub text := coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''),
                       nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub');
  parts text[] := app.photo_file_parts(name);
BEGIN
  IF sub IS NULL OR sub !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' OR parts IS NULL THEN
    RETURN false;
  END IF;
  RETURN EXISTS (SELECT 1 FROM public.memberships m
                 WHERE m.shop_id = parts[1]::uuid AND m.profile_id = sub::uuid AND m.role IN ('owner', 'admin', 'reception'))
    AND NOT EXISTS (SELECT 1 FROM public.reception_photos p
                    WHERE p.shop_id = parts[1]::uuid AND p.reception_id = parts[2]::uuid AND name IN (p.path, p.thumb_path))
    AND ((sender = sub AND NOT EXISTS (SELECT 1 FROM public.photo_deletions d WHERE d.path = name))
         OR EXISTS (SELECT 1 FROM public.photo_deletions d WHERE d.path = name AND d.queued_by = sub::uuid));
END
$$;
DO $$
BEGIN
  IF to_regclass('storage.objects') IS NOT NULL THEN
    -- Private, JPEG only, 2 MB at most: Storage refuses anything else before a policy is asked.
    INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    VALUES ('reception-photos', 'reception-photos', false, 2097152, ARRAY['image/jpeg'])
    ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = 2097152, allowed_mime_types = ARRAY['image/jpeg'];
    DROP POLICY IF EXISTS reception_photos_read ON storage.objects;
    CREATE POLICY reception_photos_read ON storage.objects
      FOR SELECT TO authenticated
      USING (bucket_id = 'reception-photos' AND (app.photo_file_allowed(name, 'read') OR app.photo_file_gone(name, owner_id)));
    DROP POLICY IF EXISTS reception_photos_write ON storage.objects;
    CREATE POLICY reception_photos_write ON storage.objects
      FOR INSERT TO authenticated
      WITH CHECK (bucket_id = 'reception-photos' AND app.photo_file_allowed(name, 'write'));
    DROP POLICY IF EXISTS reception_photos_delete ON storage.objects;
    CREATE POLICY reception_photos_delete ON storage.objects
      FOR DELETE TO authenticated
      USING (bucket_id = 'reception-photos' AND app.photo_file_gone(name, owner_id));
  END IF;
END
$$;

-- Who brought each reception's phone, and the address a link's code went to (F2-J4), for the roles that see contacts (R12), in the caller's shop.
DROP FUNCTION IF EXISTS app.reception_contacts(uuid[]);
CREATE FUNCTION app.reception_contacts(ids uuid[])
  RETURNS TABLE (reception uuid, brought_by_phone text, accepted_email text)
  LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
  AS $$
DECLARE
  acting public.role := app.actor_role();
BEGIN
  IF acting IS NULL OR acting = 'mechanic' THEN
    RAISE EXCEPTION 'customer_contacts_not_allowed' USING ERRCODE = 'MB030';
  END IF;
  RETURN QUERY
    SELECT r.id, r.brought_by_phone, r.accepted_email
    FROM public.receptions r
    WHERE r.shop_id = app.shop_id() AND r.id = ANY (ids);
END
$$;

-- Who brought each corrected reception's phone, before and after (F2-H2), for the roles that see contacts (R12), in the caller's shop.
CREATE OR REPLACE FUNCTION app.correction_contacts(ids uuid[])
  RETURNS TABLE (correction uuid, phone_before text, phone_after text)
  LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
  AS $$
DECLARE
  acting public.role := app.actor_role();
BEGIN
  IF acting IS NULL OR acting = 'mechanic' THEN
    RAISE EXCEPTION 'customer_contacts_not_allowed' USING ERRCODE = 'MB030';
  END IF;
  RETURN QUERY
    SELECT c.id, c.phone_before, c.phone_after
    FROM public.reception_corrections c
    WHERE c.shop_id = app.shop_id() AND c.reception_id = ANY (ids) AND c.part = 'brought_by';
END
$$;

-- Whether a name on a reception is that of whoever brought the vehicle, now or before a correction, and not the customer's: someone else, whom the copy handed over never names.
CREATE OR REPLACE FUNCTION app.is_bringer(shop uuid, reception uuid, person text, customer_name text) RETURNS boolean
  LANGUAGE sql STABLE SET search_path = ''
  AS $$
  SELECT coalesce(app.search_key(person) <> app.search_key(customer_name)
    AND app.search_key(person) IN (
      SELECT app.search_key(r.brought_by_name) FROM public.receptions r WHERE r.shop_id = shop AND r.id = reception
      UNION ALL
      SELECT app.search_key(n.name) FROM public.reception_corrections x
      CROSS JOIN LATERAL (VALUES (x.before ->> 'name'), (x.after ->> 'name')) n (name)
      WHERE x.shop_id = shop AND x.reception_id = reception AND x.part = 'brought_by'), false)
  $$;
-- What the shop holds of a customer, to hand over when they ask (R16, F2-K; what it leaves out is in docs/f2.md): the owner's alone (R12), in their shop; nothing once erased. Each one leaves its line in both histories (F2-K2).
CREATE OR REPLACE FUNCTION app.customer_export(customer uuid) RETURNS jsonb
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
  AS $$
DECLARE
  shop uuid := app.shop_id();
  held jsonb;
BEGIN
  IF app.actor_role() IS DISTINCT FROM 'owner' THEN
    RAISE EXCEPTION 'customer_contacts_not_allowed' USING ERRCODE = 'MB030';
  END IF;
  -- An erasure under way ends first: what it took is not handed over, nor its line named.
  PERFORM 1 FROM public.customers c WHERE c.shop_id = shop AND c.id = customer FOR SHARE;
  held := (
    SELECT jsonb_build_object(
      'customer', jsonb_build_object('kind', c.kind, 'name', c.name, 'phone', c.phone, 'has_whatsapp', c.has_whatsapp,
        'email', c.email, 'id_type', c.id_type, 'id_number', c.id_number, 'contact_name', c.contact_name,
        'contact_phone', c.contact_phone, 'notes', c.notes, 'created_at', c.created_at),
      'vehicles', coalesce((
        SELECT jsonb_agg(jsonb_build_object('plate', v.plate, 'no_plate', v.no_plate, 'type', v.type,
          'make', coalesce(k.name, v.make_other), 'model', coalesce(m.name, v.model_other), 'year', v.year, 'color', v.color,
          'vin', v.vin, 'fuel', v.fuel, 'engine', v.engine, 'created_at', v.created_at, 'from_at', (
            SELECT o.from_at FROM public.vehicle_owners o
            WHERE o.shop_id = shop AND o.vehicle_id = v.id AND o.customer_id = c.id AND o.to_at IS NULL)) ORDER BY v.created_at, v.id)
        FROM public.vehicles v
        LEFT JOIN public.vehicle_makes k ON k.id = v.make_id
        LEFT JOIN public.vehicle_models m ON m.make_id = v.make_id AND m.id = v.model_id
        WHERE v.shop_id = shop AND v.customer_id = c.id), '[]'),
      'former', coalesce((
        -- A plate given to it since is its new owner's, not theirs to read.
        SELECT jsonb_agg(jsonb_build_object('plate', CASE WHEN NOT EXISTS (
              SELECT 1 FROM public.customer_events x WHERE x.shop_id = shop AND x.vehicle_id = v.id AND x.action = 'vehicle.updated'
                AND x.created_at >= o.to_at AND 'plate' = ANY (string_to_array(x.detail, ','))) THEN v.plate END,
          'no_plate', v.no_plate, 'type', v.type,
          'make', coalesce(k.name, v.make_other), 'model', coalesce(m.name, v.model_other),
          'from_at', o.from_at, 'to_at', o.to_at) ORDER BY o.from_at, o.id)
        FROM public.vehicle_owners o JOIN public.vehicles v ON v.shop_id = o.shop_id AND v.id = o.vehicle_id
        LEFT JOIN public.vehicle_makes k ON k.id = v.make_id
        LEFT JOIN public.vehicle_models m ON m.make_id = v.make_id AND m.id = v.model_id
        WHERE o.shop_id = shop AND o.customer_id = c.id AND o.to_at IS NOT NULL), '[]'),
      'receptions', coalesce((
        SELECT jsonb_agg(jsonb_build_object('number', r.number, 'status', r.status,
          'plate', coalesce(r.plate_snapshot, v.plate), 'no_plate', v.no_plate, 'type', v.type,
          'customer_name', r.customer_snapshot ->> 'name', 'reported', r.reported, 'odometer_km', r.odometer_km,
          'odometer_unreadable', r.odometer_unreadable, 'fuel', r.fuel, 'fuel_unreadable', r.fuel_unreadable,
          'damage_drawing', r.damage_drawing, 'damages', r.damages, 'belongings', r.belongings,
          'belongings_note', r.belongings_note, 'photos_none_reason', r.photos_none_reason)
          || jsonb_build_object('notice_version', r.notice_version, 'received_at', r.received_at, 'promised_at', r.promised_at, 'accepted_via', r.accepted_via,
          -- Whoever brought the vehicle is someone else (F2-K2): never named, nor as who accepted.
          'accepted_by', CASE WHEN NOT b.accepted THEN r.accepted_by END, 'accepted_by_bringer', b.accepted, 'accepted_email', r.accepted_email, 'accepted_at', r.accepted_at,
          'terms_version', r.terms_version, 'terms_text', r.terms_text, 'voided_at', r.voided_at, 'void_reason', r.void_reason,
          'photos', coalesce((
            SELECT jsonb_agg(jsonb_build_object('slot', p.slot, 'zone', p.zone, 'caption', p.caption, 'path', p.path, 'created_at', p.created_at)
                             ORDER BY p.created_at, p.id)
            FROM public.reception_photos p WHERE p.shop_id = shop AND p.reception_id = r.id), '[]'),
          'estimates', coalesce((
            SELECT jsonb_agg(jsonb_build_object('estimated_at', e.estimated_at, 'created_at', e.created_at) ORDER BY e.created_at, e.id)
            FROM public.reception_estimates e WHERE e.shop_id = shop AND e.reception_id = r.id), '[]'),
          'corrections', coalesce((
            SELECT jsonb_agg(jsonb_build_object('part', x.part, 'before', x.before, 'after', x.after,
                             'phone_before', x.phone_before, 'phone_after', x.phone_after, 'created_at', x.created_at)
                             ORDER BY x.created_at, x.id)
            FROM public.reception_corrections x WHERE x.shop_id = shop AND x.reception_id = r.id AND x.part <> 'brought_by'), '[]'),
          -- Its order (docs/f3.md, R27): where it is, and its history; who took the vehicle, unless it is who brought it.
          'order', (
            SELECT jsonb_build_object('state', o.state, 'since', o.since, 'voided_at', o.voided_at, 'events', coalesce((
              SELECT jsonb_agg(jsonb_build_object('action', e.action, 'from_state', e.from_state, 'to_state', e.to_state,
                               'delivered_to', CASE WHEN NOT app.is_bringer(r.shop_id, r.id, e.delivered_to, c.name) THEN e.delivered_to END,
                               'delivered_to_bringer', app.is_bringer(r.shop_id, r.id, e.delivered_to, c.name),
                               'reason', e.reason, 'created_at', e.created_at) ORDER BY e.seq)
              FROM public.work_order_events e
              -- Who works on it is the shop's (F3-C): a line that only says so is none of theirs.
              WHERE e.shop_id = o.shop_id AND e.order_id = o.id AND e.action NOT IN ('assigned', 'unassigned', 'mechanic_left')), '[]'))
            FROM public.work_orders o WHERE o.shop_id = shop AND o.reception_id = r.id))
          ORDER BY r.received_at NULLS LAST, r.created_at, r.id)
        FROM public.receptions r JOIN public.vehicles v ON v.shop_id = r.shop_id AND v.id = r.vehicle_id
        CROSS JOIN LATERAL (SELECT app.is_bringer(r.shop_id, r.id, r.accepted_by, c.name) AS accepted) b
        -- One in progress is its vehicle's owner's now, whoever it had when last saved (F2-K2).
        WHERE r.shop_id = shop AND CASE WHEN r.status = 'draft' THEN v.customer_id ELSE r.customer_id END = c.id), '[]'))
    FROM public.customers c
    WHERE c.shop_id = shop AND c.id = customer AND c.erased_at IS NULL);
  IF held IS NOT NULL THEN
    INSERT INTO public.customer_events (shop_id, actor_id, action, customer_id)
    VALUES (shop, app.profile_id(), 'customer.exported', customer);
    INSERT INTO public.membership_events (shop_id, actor_id, action, customer_id)
    VALUES (shop, app.profile_id(), 'customer.exported', customer);
  END IF;
  RETURN held;
END
$$;

-- A customer's data ends with time (R15, F2-K2). Due: 5 years since their last reception, a voided one too, or since they were added with none; never with one in progress, nor with a vehicle in the shop (docs/f3.md, R8).
CREATE OR REPLACE FUNCTION app.customer_due(shop uuid, customer uuid) RETURNS boolean
  LANGUAGE sql STABLE SET search_path = ''
  AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.customers c
    WHERE c.shop_id = shop AND c.id = customer AND c.erased_at IS NULL AND c.created_at <= now() - interval '5 years'
      AND NOT EXISTS (SELECT 1 FROM public.receptions r
                      WHERE r.shop_id = c.shop_id AND r.customer_id = c.id
                        AND (r.status = 'draft' OR r.received_at > now() - interval '5 years'))
      AND NOT EXISTS (SELECT 1 FROM public.vehicles v JOIN public.receptions r ON r.shop_id = v.shop_id AND r.vehicle_id = v.id
                      WHERE v.shop_id = c.shop_id AND v.customer_id = c.id AND r.status = 'draft')
      AND app.open_order_of_customer(c.shop_id, c.id) IS NULL)
  $$;
-- The owner's alone (R12): the list in Inicio, and «Conservar» on one noticed.
GRANT SELECT (shop_id, customer_id, noticed_at, kept_until), UPDATE (kept_until) ON public.customer_retention TO app_user;
DROP POLICY IF EXISTS customer_retention_owner ON public.customer_retention;
CREATE POLICY customer_retention_owner ON public.customer_retention
  FOR SELECT TO app_user
  USING (shop_id = (SELECT app.shop_id()) AND (SELECT app.actor_role()) = 'owner');
DROP POLICY IF EXISTS customer_retention_keep ON public.customer_retention;
CREATE POLICY customer_retention_keep ON public.customer_retention
  FOR UPDATE TO app_user
  USING (shop_id = (SELECT app.shop_id()) AND (SELECT app.actor_role()) = 'owner' AND noticed_at IS NOT NULL)
  WITH CHECK (shop_id = (SELECT app.shop_id()) AND (SELECT app.actor_role()) = 'owner');
-- «Conservar» answers the notice for a year from now, whatever was sent.
CREATE OR REPLACE FUNCTION app.customer_retention_guard() RETURNS trigger
  LANGUAGE plpgsql SET search_path = ''
  AS $$
BEGIN
  IF current_user = 'app_user' THEN
    NEW := OLD;
    NEW.noticed_at := NULL;
    NEW.kept_until := now() + interval '1 year';
  END IF;
  RETURN NEW;
END
$$;
CREATE OR REPLACE TRIGGER customer_retention_guard BEFORE UPDATE ON public.customer_retention
  FOR EACH ROW EXECUTE FUNCTION app.customer_retention_guard();
CREATE OR REPLACE FUNCTION app.customer_retention_log() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
  AS $$
BEGIN
  INSERT INTO public.customer_events (shop_id, actor_id, action, customer_id)
  VALUES (NEW.shop_id, app.profile_id(), 'customer.kept', NEW.customer_id);
  INSERT INTO public.membership_events (shop_id, actor_id, action, customer_id)
  VALUES (NEW.shop_id, app.profile_id(), 'customer.kept', NEW.customer_id);
  RETURN NULL;
END
$$;
CREATE OR REPLACE TRIGGER customer_retention_log AFTER UPDATE ON public.customer_retention
  FOR EACH ROW WHEN (OLD.noticed_at IS NOT NULL AND NEW.kept_until IS NOT NULL) EXECUTE FUNCTION app.customer_retention_log();
-- The daily job, every shop's: who is due gets their notice, its 30 days counted from here; one no longer due loses it.
CREATE OR REPLACE FUNCTION app.notice_due_customers(most int) RETURNS int
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
  AS $$
DECLARE
  noticed int;
BEGIN
  IF app.job_kind() IS DISTINCT FROM 'customer_retention' THEN
    RAISE EXCEPTION 'customer_retention_job' USING ERRCODE = 'insufficient_privilege';
  END IF;
  DELETE FROM public.customer_retention k WHERE k.noticed_at IS NOT NULL AND NOT app.customer_due(k.shop_id, k.customer_id);
  INSERT INTO public.customer_retention AS k (shop_id, customer_id, noticed_at)
  SELECT x.shop_id, x.id, now() FROM (
    -- The rule's own conditions, in one pass over everyone, for speed; app.customer_due, the rule, is then asked of a hundred at most.
    SELECT c.shop_id, c.id FROM public.customers c
    WHERE c.erased_at IS NULL AND c.created_at <= now() - interval '5 years'
      AND NOT EXISTS (SELECT 1 FROM public.customer_retention o
                      WHERE o.shop_id = c.shop_id AND o.customer_id = c.id AND (o.noticed_at IS NOT NULL OR o.kept_until > now()))
      AND NOT EXISTS (SELECT 1 FROM public.receptions r
                      WHERE r.shop_id = c.shop_id AND r.customer_id = c.id
                        AND (r.status = 'draft' OR r.received_at > now() - interval '5 years'))
      AND NOT EXISTS (SELECT 1 FROM public.vehicles v JOIN public.receptions r ON r.shop_id = v.shop_id AND r.vehicle_id = v.id
                      WHERE v.shop_id = c.shop_id AND v.customer_id = c.id AND r.status = 'draft')
      AND NOT EXISTS (SELECT 1 FROM public.receptions r JOIN public.work_orders o ON o.shop_id = r.shop_id AND o.reception_id = r.id
                      WHERE r.shop_id = c.shop_id AND r.customer_id = c.id AND o.state <> 'entregado' AND o.voided_at IS NULL)
      AND NOT EXISTS (SELECT 1 FROM public.vehicles v JOIN public.receptions r ON r.shop_id = v.shop_id AND r.vehicle_id = v.id
                      JOIN public.work_orders o ON o.shop_id = r.shop_id AND o.reception_id = r.id
                      JOIN public.customers b ON b.shop_id = r.shop_id AND b.id = r.customer_id
                      WHERE v.shop_id = c.shop_id AND v.customer_id = c.id AND o.state <> 'entregado' AND o.voided_at IS NULL AND b.erased_at IS NULL)
    ORDER BY c.created_at, c.id LIMIT most) x
  WHERE app.customer_due(x.shop_id, x.id)
  ON CONFLICT (shop_id, customer_id) DO UPDATE SET noticed_at = now(), kept_until = NULL;
  GET DIAGNOSTICS noticed = ROW_COUNT;
  RETURN noticed;
END
$$;
-- 30 days after the notice with no answer, R16's erasure, by no person, one customer a transaction; false once they came back or were kept.
DROP POLICY IF EXISTS customer_retention_ended ON public.customer_retention;
GRANT SELECT (shop_id, customer_id, noticed_at) ON public.customer_retention TO app_job;
CREATE POLICY customer_retention_ended ON public.customer_retention
  FOR SELECT TO app_job
  USING ((SELECT app.job_kind()) = 'customer_retention' AND noticed_at <= now() - interval '30 days');
CREATE OR REPLACE FUNCTION app.erase_due_customer(shop uuid, customer uuid) RETURNS boolean
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
  AS $$
BEGIN
  IF app.job_kind() IS DISTINCT FROM 'customer_retention' THEN
    RAISE EXCEPTION 'customer_retention_job' USING ERRCODE = 'insufficient_privilege';
  END IF;
  -- Every lock in the owner's own erasure's order, so neither waits for the other in a circle: their receptions, the customer, the notice.
  PERFORM app.hold_reception(r.id) FROM (
    SELECT x.id FROM public.receptions x
    WHERE x.shop_id = shop AND (x.customer_id = customer
      OR x.vehicle_id IN (SELECT v.id FROM public.vehicles v WHERE v.shop_id = shop AND v.customer_id = customer))
    ORDER BY x.id) r;
  -- A reception starting now holds its customer's key: this waits for it, and the check below sees it.
  PERFORM 1 FROM public.customers c WHERE c.shop_id = shop AND c.id = customer FOR UPDATE;
  PERFORM 1 FROM public.customer_retention o
  WHERE o.shop_id = shop AND o.customer_id = customer AND o.noticed_at <= now() - interval '30 days' FOR UPDATE;
  IF NOT FOUND THEN
    RETURN false;
  END IF;
  IF NOT app.customer_due(shop, customer) THEN
    DELETE FROM public.customer_retention o WHERE o.shop_id = shop AND o.customer_id = customer;
    RETURN false;
  END IF;
  UPDATE public.customers c SET erased_at = now() WHERE c.shop_id = shop AND c.id = customer;
  RETURN true;
END
$$;

-- R18's next number, only from the guard: the counter's row stays locked until commit, so a rollback leaves no gap.
CREATE OR REPLACE FUNCTION app.next_reception_number(shop uuid) RETURNS integer
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
  AS $$
DECLARE
  taken integer;
BEGIN
  IF pg_trigger_depth() = 0 OR (app.shop_id() IS NOT NULL AND shop IS DISTINCT FROM app.shop_id()) THEN
    RAISE EXCEPTION 'reception_number_not_allowed' USING ERRCODE = 'insufficient_privilege';
  END IF;
  INSERT INTO public.shop_counters AS c (shop_id, next_reception) VALUES (shop, 2)
  ON CONFLICT (shop_id) DO UPDATE SET next_reception = c.next_reception + 1
  RETURNING c.next_reception - 1 INTO taken;
  RETURN taken;
END
$$;

-- Step 5's drawings (docs/f2.md, F2-G): the one a vehicle's type is marked on; src/lib/damage.ts holds the same lists.
CREATE OR REPLACE FUNCTION app.damage_drawing(type public.vehicle_type) RETURNS text
  LANGUAGE sql IMMUTABLE SET search_path = ''
  AS $$ SELECT CASE type WHEN 'automobile' THEN 'car' WHEN 'suv' THEN 'suv' WHEN 'pickup' THEN 'pickup'
                         WHEN 'van' THEN 'van' WHEN 'microbus' THEN 'van'
                         WHEN 'light_truck' THEN 'truck' WHEN 'heavy_truck' THEN 'truck'
                         WHEN 'tractor_unit' THEN 'tractor' WHEN 'midibus' THEN 'bus' WHEN 'bus' THEN 'bus'
                         WHEN 'motorcycle' THEN 'motorcycle' WHEN 'moped' THEN 'motorcycle' WHEN 'quad' THEN 'quad'
                         WHEN 'special_equipment' THEN 'other' WHEN 'other' THEN 'other' END $$;
-- A drawing's zones in the form's order: front to back, then each side's parts, left then right; none for a drawing it lacks.
CREATE OR REPLACE FUNCTION app.damage_zones(drawing text) RETURNS text[]
  LANGUAGE sql IMMUTABLE SET search_path = ''
  AS $$
  SELECT d.whole || ARRAY(SELECT s || '_' || p
                          FROM unnest(ARRAY['left', 'right']) WITH ORDINALITY AS a (s, i),
                               unnest(d.side) WITH ORDINALITY AS b (p, j)
                          ORDER BY i, j)
  FROM (VALUES
    ('car', ARRAY['front', 'hood', 'windshield', 'roof', 'rear_glass', 'trunk', 'rear'],
            ARRAY['front_fender', 'front_door', 'rear_door', 'rear_fender', 'front_wheel', 'rear_wheel', 'mirror',
                  'headlight', 'taillight', 'front_window', 'rear_window']),
    ('suv', ARRAY['front', 'hood', 'windshield', 'roof', 'rear_glass', 'tailgate', 'rear'],
            ARRAY['front_fender', 'front_door', 'rear_door', 'rear_fender', 'front_wheel', 'rear_wheel', 'mirror',
                  'headlight', 'taillight', 'front_window', 'rear_window']),
    ('van', ARRAY['front', 'windshield', 'roof', 'rear_glass', 'tailgate', 'rear'],
            ARRAY['front_fender', 'front_door', 'rear_door', 'rear_fender', 'front_wheel', 'rear_wheel', 'mirror',
                  'headlight', 'taillight', 'front_window', 'rear_window']),
    ('pickup', ARRAY['front', 'hood', 'windshield', 'roof', 'rear_glass', 'bed', 'tailgate', 'rear'],
               ARRAY['front_fender', 'front_door', 'rear_door', 'bed_side', 'front_wheel', 'rear_wheel', 'mirror',
                     'headlight', 'taillight', 'front_window', 'rear_window']),
    ('truck', ARRAY['front', 'windshield', 'roof', 'cargo', 'rear', 'rear_bumper'],
              ARRAY['front_door', 'cargo_side', 'front_wheel', 'rear_wheel', 'mirror',
                    'headlight', 'taillight', 'front_window']),
    ('tractor', ARRAY['front', 'hood', 'windshield', 'roof', 'chassis', 'rear'],
                ARRAY['front_fender', 'front_door', 'fuel_tank', 'chassis_side', 'front_wheel', 'rear_wheel', 'mirror',
                      'headlight', 'taillight', 'front_window']),
    ('bus', ARRAY['front', 'windshield', 'roof', 'rear_glass', 'rear', 'front_door', 'rear_door'],
            ARRAY['front_side', 'middle_side', 'rear_side', 'front_wheel', 'rear_wheel', 'mirror',
                  'headlight', 'taillight', 'front_window', 'rear_window']),
    ('motorcycle', ARRAY['front', 'headlight', 'handlebar', 'tank', 'seat', 'rear', 'taillight',
                         'front_wheel', 'rear_wheel', 'exhaust'],
                   ARRAY['fairing', 'side', 'mirror']),
    ('quad', ARRAY['front', 'front_rack', 'handlebar', 'seat', 'rear_rack', 'rear'],
             ARRAY['front_fender', 'side', 'rear_fender', 'front_wheel', 'rear_wheel', 'headlight', 'taillight']),
    ('other', ARRAY['front', 'glass', 'top', 'lights', 'rear'], ARRAY['side', 'front_wheel', 'rear_wheel'])
  ) AS d (id, whole, side)
  WHERE d.id = drawing
  $$;
-- The damages a drawing's part can have (DANOS3, DANOS4): by its kind of part, bodywork where none is said; null for a part it lacks.
CREATE OR REPLACE FUNCTION app.damage_kinds(drawing text, zone text) RETURNS text[]
  LANGUAGE sql IMMUTABLE SET search_path = ''
  AS $$
  SELECT CASE
    WHEN NOT coalesce(zone = ANY (app.damage_zones(drawing)), false) THEN NULL
    WHEN (drawing, zone) IN (('truck', 'rear'), ('tractor', 'rear')) THEN ARRAY['scratch', 'dent', 'rust']
    WHEN (drawing, regexp_replace(zone, '^(left|right)_', '')) IN
         (('bus', 'front_door'), ('bus', 'rear_door'), ('motorcycle', 'side'), ('quad', 'side')) THEN ARRAY['scratch', 'dent', 'broken']
    WHEN (drawing, regexp_replace(zone, '^(left|right)_', '')) IN
         (('motorcycle', 'fairing'), ('quad', 'front_fender'), ('quad', 'rear_fender')) THEN ARRAY['scratch', 'broken', 'loose', 'missing']
    ELSE CASE regexp_replace(zone, '^(left|right)_', '')
      WHEN 'front' THEN ARRAY['scratch', 'dent', 'broken']
      WHEN 'rear' THEN ARRAY['scratch', 'dent', 'broken']
      WHEN 'rear_bumper' THEN ARRAY['scratch', 'dent', 'broken']
      WHEN 'windshield' THEN ARRAY['chipped', 'broken']
      WHEN 'rear_glass' THEN ARRAY['chipped', 'broken']
      WHEN 'front_window' THEN ARRAY['chipped', 'broken']
      WHEN 'rear_window' THEN ARRAY['chipped', 'broken']
      WHEN 'glass' THEN ARRAY['chipped', 'broken']
      WHEN 'headlight' THEN ARRAY['broken', 'dull']
      WHEN 'taillight' THEN ARRAY['broken', 'dull']
      WHEN 'lights' THEN ARRAY['broken', 'dull']
      WHEN 'mirror' THEN ARRAY['scratch', 'broken', 'loose', 'missing']
      WHEN 'front_wheel' THEN ARRAY['flat', 'blown', 'worn', 'rim_scratch', 'rim_dent']
      WHEN 'rear_wheel' THEN ARRAY['flat', 'blown', 'worn', 'rim_scratch', 'rim_dent']
      WHEN 'chassis' THEN ARRAY['dent', 'rust', 'broken', 'worn']
      WHEN 'handlebar' THEN ARRAY['scratch', 'bent', 'rust', 'broken']
      WHEN 'front_rack' THEN ARRAY['scratch', 'bent', 'rust', 'broken']
      WHEN 'rear_rack' THEN ARRAY['scratch', 'bent', 'rust', 'broken']
      WHEN 'seat' THEN ARRAY['torn', 'stained', 'loose']
      WHEN 'exhaust' THEN ARRAY['scratch', 'dent', 'rust', 'loose']
      ELSE ARRAY['scratch', 'dent', 'rust']
    END
  END
  $$;
-- A part's damages in a list of marks, as {zone, kinds} or as the {zone, kind} of before DANOS3; none when it has no mark.
CREATE OR REPLACE FUNCTION app.marked_kinds(damages jsonb, zone text) RETURNS text[]
  LANGUAGE sql IMMUTABLE SET search_path = ''
  AS $$
  SELECT ARRAY(SELECT jsonb_array_elements_text(coalesce(m -> 'kinds', jsonb_build_array(m -> 'kind')))
               FROM jsonb_array_elements(coalesce(damages, '[]'::jsonb)) AS m
               WHERE m ->> 'zone' = zone)
  $$;
-- Marks a drawing takes: a list of {zone, kinds, note?}, or one of before as it was saved, each zone the drawing's and once, its damages once each and the part's own (or those its saved mark, `was`, already had), a trimmed note of 1 to 200.
DROP FUNCTION IF EXISTS app.damages_ok(text, jsonb);
CREATE OR REPLACE FUNCTION app.damages_ok(drawing text, damages jsonb, was jsonb) RETURNS boolean
  LANGUAGE sql IMMUTABLE SET search_path = ''
  AS $$
  SELECT CASE
    WHEN app.damage_zones(drawing) IS NULL OR damages IS NULL OR jsonb_typeof(damages) <> 'array' THEN false
    ELSE (SELECT count(*) = count(DISTINCT m ->> 'zone')
                 AND coalesce(bool_and(CASE
                   WHEN jsonb_typeof(m) <> 'object' THEN false
                   WHEN jsonb_typeof(m -> 'zone') IS DISTINCT FROM 'string' THEN false
                   WHEN NOT (m ->> 'zone') = ANY (app.damage_zones(drawing)) THEN false
                   WHEN m ? 'note' AND (jsonb_typeof(m -> 'note') <> 'string'
                                        OR char_length(m ->> 'note') NOT BETWEEN 1 AND 200
                                        OR (m ->> 'note') <> btrim(m ->> 'note', E' \t\r\n')) THEN false
                   -- One damage, as the code before DANOS3 wrote it: only a mark saved so, and as it was.
                   WHEN m ? 'kind' THEN EXISTS (SELECT 1 FROM jsonb_array_elements(coalesce(was, '[]'::jsonb)) AS o (b) WHERE b = m)
                   WHEN m - ARRAY['zone', 'kinds', 'note'] <> '{}'::jsonb OR jsonb_typeof(m -> 'kinds') <> 'array' THEN false
                   ELSE (SELECT count(*) > 0 AND count(*) = count(DISTINCT k)
                                AND bool_and(jsonb_typeof(k) = 'string' AND coalesce(
                                  (k #>> '{}') = ANY (app.damage_kinds(drawing, m ->> 'zone') || app.marked_kinds(was, m ->> 'zone')), false))
                         FROM jsonb_array_elements(m -> 'kinds') AS l (k))
                 END), true)
          FROM jsonb_array_elements(damages) AS e (m))
  END
  $$;

-- Step 6's items (docs/f2.md, F2-G2): what a customer leaves, in the form's order, and which are counted; src/lib/belongings.ts holds the same list.
CREATE OR REPLACE FUNCTION app.belonging_items() RETURNS TABLE (item text, counted boolean)
  LANGUAGE sql IMMUTABLE SET search_path = ''
  AS $$ VALUES ('spare_tire', true), ('jack', false), ('tools', false), ('radio', false), ('documents', false),
               ('child_seat', true), ('valuables', false), ('other', false) $$;
-- Belongings a reception takes: a list of {item, qty?, text?}, each item once; how many (1 to 9) on a counted one only, trimmed words (1 to 200) on «other» only.
CREATE OR REPLACE FUNCTION app.belongings_ok(belongings jsonb) RETURNS boolean
  LANGUAGE sql IMMUTABLE SET search_path = ''
  AS $$
  SELECT CASE
    WHEN belongings IS NULL OR jsonb_typeof(belongings) <> 'array' THEN false
    ELSE (SELECT count(*) = count(DISTINCT b ->> 'item')
                 AND coalesce(bool_and(CASE
                   WHEN jsonb_typeof(b) <> 'object' THEN false
                   WHEN b - ARRAY['item', 'qty', 'text'] <> '{}'::jsonb THEN false
                   WHEN jsonb_typeof(b -> 'item') IS DISTINCT FROM 'string' THEN false
                   ELSE EXISTS (
                     SELECT 1 FROM app.belonging_items() i
                     WHERE i.item = b ->> 'item'
                       AND CASE WHEN i.counted
                                THEN jsonb_typeof(b -> 'qty') IS NOT DISTINCT FROM 'number' AND (b ->> 'qty') ~ '^[1-9]$'
                                ELSE NOT b ? 'qty' END
                       AND CASE WHEN i.item = 'other'
                                THEN jsonb_typeof(b -> 'text') IS NOT DISTINCT FROM 'string'
                                     AND char_length(b ->> 'text') BETWEEN 1 AND 200
                                     AND (b ->> 'text') = btrim(b ->> 'text', E' \t\r\n')
                                ELSE NOT b ? 'text' END)
                 END), true)
          FROM jsonb_array_elements(belongings) AS e (b))
  END
  $$;

-- A list of objects without one key, in its order: an erased customer's words out of the marks and the belongings (R16).
CREATE OR REPLACE FUNCTION app.without_key(list jsonb, key text) RETURNS jsonb
  LANGUAGE sql IMMUTABLE SET search_path = ''
  AS $$
  SELECT CASE WHEN jsonb_typeof(list) = 'array'
    THEN (SELECT coalesce(jsonb_agg(e - key ORDER BY n), '[]'::jsonb)
          FROM jsonb_array_elements(list) WITH ORDINALITY AS t (e, n))
    ELSE list END
  $$;

-- A moment's day in Costa Rica, UTC−6 all year: R12's «same day» for reception's corrections (F2-H2).
CREATE OR REPLACE FUNCTION app.cr_day(at timestamptz) RETURNS date
  LANGUAGE sql STABLE SET search_path = ''
  AS $$ SELECT (at AT TIME ZONE 'America/Costa_Rica')::date $$;
-- A correction's side without an erased customer's words (R16): the name, the report, the marks' notes, the belongings' words.
CREATE OR REPLACE FUNCTION app.correction_without_words(part text, side jsonb) RETURNS jsonb
  LANGUAGE sql IMMUTABLE SET search_path = ''
  AS $$
  SELECT CASE part
    WHEN 'brought_by' THEN jsonb_build_object('name', NULL)
    WHEN 'reported' THEN jsonb_build_object('reported', NULL)
    WHEN 'damages' THEN jsonb_build_object('damages', app.without_key(side -> 'damages', 'note'))
    WHEN 'belongings' THEN jsonb_build_object('belongings', app.without_key(side -> 'belongings', 'text'), 'note', NULL)
    ELSE side END
  $$;

-- As the caller: dates, counts revisions, keeps the furthest step and who saved, normalizes, follows the vehicle's owner, holds the marks and the belongings, and numbers and records the acceptance on receiving.
CREATE OR REPLACE FUNCTION app.receptions_guard() RETURNS trigger
  LANGUAGE plpgsql SET search_path = ''
  AS $$
DECLARE
  owner_id uuid;
  erased boolean;
  car_plate text;
  car_type public.vehicle_type;
  acting public.role := app.actor_role();
  -- A member's own change of a received or voided reception (F2-H2); the database's owner and an erasure's trigger (R16) only empty words.
  own boolean := TG_OP = 'UPDATE' AND OLD.status <> 'draft' AND pg_trigger_depth() = 1 AND acting IS NOT NULL;
  -- A member's statement that sets the estimated date and nothing else (F2-J3): any day.
  estimating boolean := own AND coalesce(current_setting('app.estimating', true), '') = 'on';
  -- The customer's «Acepto» through their link (F2-J3): app.reception_accept alone, no member, no trigger above it.
  accepting boolean := TG_OP = 'UPDATE' AND OLD.status <> 'draft' AND pg_trigger_depth() = 1 AND acting IS NULL
    AND coalesce(current_setting('app.accepting', true), '') = 'on';
  estimated timestamptz;
  mail text;
  notice text;
  -- A member's save that passes no step (F2-I3): a move's, kept as typed, or a photo's that unticks «none»; the furthest step unchanged.
  moving boolean := TG_OP = 'UPDATE' AND OLD.status = 'draft' AND NEW.status = 'draft' AND pg_trigger_depth() = 1
    AND acting IS NOT NULL AND coalesce(current_setting('app.moving', true), '') = 'on';
  -- The step a save writes, before the furthest one is kept: a step left without its answer by a move is asked only by a save past it.
  asked integer := NEW.step;
  -- The steps whose answers this save must hold: none for a move, all for receiving.
  due integer;
  reason text;
  -- The order its vehicle is in the shop with.
  in_shop uuid;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    NEW.vehicle_id := OLD.vehicle_id;
    NEW.created_by := OLD.created_by;
    NEW.created_at := OLD.created_at;
    NEW.revision := OLD.revision + 1;
    NEW.step := CASE WHEN moving THEN OLD.step ELSE greatest(NEW.step, OLD.step) END;
    NEW.updated_by := coalesce(app.profile_id(), OLD.updated_by);
  ELSE
    NEW.created_by := app.profile_id();
    NEW.updated_by := app.profile_id();
    NEW.created_at := now();
    NEW.revision := 1;
  END IF;
  NEW.updated_at := now();
  NEW.brought_by_name := nullif(btrim(NEW.brought_by_name, E' \t\r\n'), '');
  NEW.brought_by_phone := nullif(btrim(NEW.brought_by_phone, E' \t\r\n'), '');
  NEW.brought_by_phone := coalesce(app.phone_e164(NEW.brought_by_phone), NEW.brought_by_phone);
  NEW.reported := nullif(btrim(NEW.reported, E' \t\r\n'), '');
  NEW.belongings_note := nullif(btrim(NEW.belongings_note, E' \t\r\n'), '');
  NEW.accepted_by := nullif(btrim(NEW.accepted_by, E' \t\r\n'), '');
  NEW.void_reason := nullif(btrim(NEW.void_reason, E' \t\r\n'), '');
  NEW.photos_none_reason := nullif(btrim(NEW.photos_none_reason, E' \t\r\n'), '');
  -- R12: a voided one never changes; reception corrects only on the day it was received, in Costa Rica, and sets the estimated date any day; voiding is the owner's and the admin's.
  IF own AND (OLD.status = 'voided' OR acting NOT IN ('owner', 'admin', 'reception')
              OR (acting = 'reception' AND NEW.status <> 'voided' AND NOT estimating
                  AND app.cr_day(OLD.received_at) <> app.cr_day(now()))) THEN
    RAISE EXCEPTION 'reception_correction_not_allowed' USING ERRCODE = 'MB036';
  END IF;
  IF own AND NEW.status = 'voided' AND acting NOT IN ('owner', 'admin') THEN
    RAISE EXCEPTION 'reception_void_not_allowed' USING ERRCODE = 'MB037';
  END IF;
  -- Received from a draft (F2-H), voided from received by a member (F2-H2); nothing else moves.
  IF (NEW.status = 'voided' AND (TG_OP = 'INSERT' OR OLD.status <> 'voided') AND NOT own)
     OR (TG_OP = 'UPDATE' AND OLD.status <> 'draft' AND NEW.status IS DISTINCT FROM OLD.status AND NEW.status <> 'voided') THEN
    RAISE EXCEPTION 'reception_status' USING ERRCODE = 'check_violation', CONSTRAINT = 'receptions_status';
  END IF;
  -- Step 6's belongings (F2-G2): items of the list, or none; a received one's as a member changes them, its «Otro» wordless after an erasure (R16).
  IF NEW.belongings IS NOT NULL AND NOT app.belongings_ok(NEW.belongings)
     AND NOT (TG_OP = 'UPDATE' AND OLD.status <> 'draft'
              AND CASE WHEN own THEN NEW.belongings IS NOT DISTINCT FROM OLD.belongings
                       ELSE NEW.belongings = app.without_key(OLD.belongings, 'text') END) THEN
    RAISE EXCEPTION 'reception_belongings' USING ERRCODE = 'check_violation', CONSTRAINT = 'receptions_belongings';
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.status <> 'draft' THEN
    -- The customer's acceptance through the link (F2-J3): once, of a received reception pending it; the name typed, the time the database's.
    IF accepting THEN
      IF OLD.status <> 'received' OR OLD.accepted_via IS DISTINCT FROM 'link' OR OLD.accepted_at IS NOT NULL THEN
        RAISE EXCEPTION 'reception_acceptance_done' USING ERRCODE = 'MB048';
      END IF;
      -- Never once its customer is erased (F2-K): its link has ended, and nothing takes its place.
      IF EXISTS (SELECT 1 FROM public.customers c
                 WHERE c.shop_id = OLD.shop_id AND c.id = OLD.customer_id AND c.erased_at IS NOT NULL) THEN
        RAISE EXCEPTION 'customer_erased' USING ERRCODE = 'MB029';
      END IF;
      -- With the privacy notice they had before them (R14, F2-K2).
      IF NEW.notice_version IS NULL OR NEW.notice_version = '1.0' THEN
        RAISE EXCEPTION 'reception_notice_version' USING ERRCODE = 'check_violation', CONSTRAINT = 'receptions_notice_version';
      END IF;
      reason := NEW.accepted_by;
      mail := NEW.accepted_email;
      notice := NEW.notice_version;
      NEW := OLD;
      NEW.accepted_by := reason;
      NEW.accepted_email := mail;
      NEW.notice_version := notice;
      NEW.accepted_at := now();
      NEW.revision := OLD.revision + 1;
      NEW.updated_at := now();
      RETURN NEW;
    END IF;
    -- Nothing new once its customer is erased (R16): no estimated date (F2-K2), no correction, nor a voiding's reason (F2-H3).
    IF own AND EXISTS (SELECT 1 FROM public.customers c
                       WHERE c.shop_id = OLD.shop_id AND c.id = OLD.customer_id AND c.erased_at IS NOT NULL) THEN
      RAISE EXCEPTION 'customer_erased' USING ERRCODE = 'MB029';
    END IF;
    -- The estimated date (F2-J3): set after the diagnosis, changed later, never cleared nor past; nothing else in the same statement.
    IF estimating THEN
      IF NOT coalesce(NEW.promised_at > now(), false) THEN
        RAISE EXCEPTION 'reception_promise_passed' USING ERRCODE = 'check_violation', CONSTRAINT = 'receptions_promised_at';
      END IF;
      estimated := NEW.promised_at;
      NEW := OLD;
      NEW.promised_at := estimated;
      NEW.revision := OLD.revision + 1;
      NEW.updated_at := now();
      NEW.updated_by := app.profile_id();
      RETURN NEW;
    END IF;
    -- Voiding changes nothing else: who, when and why are recorded; the number stays, never used again (R18).
    IF own AND NEW.status = 'voided' THEN
      reason := NEW.void_reason;
      -- Why, always: the check spares only the reason an erasure empties (R16).
      IF reason IS NULL THEN
        RAISE EXCEPTION 'reception_void_reason' USING ERRCODE = 'check_violation', CONSTRAINT = 'receptions_voided';
      END IF;
      NEW := OLD;
      NEW.status := 'voided';
      NEW.void_reason := reason;
      NEW.voided_at := now();
      NEW.voided_by := app.profile_id();
      NEW.revision := OLD.revision + 1;
      NEW.updated_at := now();
      NEW.updated_by := app.profile_id();
      RETURN NEW;
    END IF;
    IF own THEN
      -- A correction (F2-H2): a required part never emptied, one received without it kept so (F2-H3); marks on the drawing received; never the estimated date (F2-J3).
      IF NEW.reported IS NULL AND OLD.reported IS NOT NULL THEN
        RAISE EXCEPTION 'reception_report_missing' USING ERRCODE = 'MB038';
      END IF;
      IF (NEW.odometer_km, NEW.odometer_unreadable, NEW.fuel, NEW.fuel_unreadable)
           IS DISTINCT FROM (OLD.odometer_km, OLD.odometer_unreadable, OLD.fuel, OLD.fuel_unreadable)
         AND ((NEW.odometer_km IS NULL AND NOT NEW.odometer_unreadable) OR (NEW.fuel IS NULL AND NOT NEW.fuel_unreadable)) THEN
        RAISE EXCEPTION 'reception_reading_missing' USING ERRCODE = 'MB039';
      END IF;
      IF NEW.belongings IS NULL AND OLD.belongings IS NOT NULL THEN
        RAISE EXCEPTION 'reception_belongings_missing' USING ERRCODE = 'MB040';
      END IF;
      IF NEW.damages IS DISTINCT FROM OLD.damages AND NOT coalesce(app.damages_ok(OLD.damage_drawing, NEW.damages, OLD.damages), false) THEN
        RAISE EXCEPTION 'reception_damages' USING ERRCODE = 'check_violation', CONSTRAINT = 'receptions_damages';
      END IF;
      IF NEW.promised_at IS DISTINCT FROM OLD.promised_at THEN
        RAISE EXCEPTION 'reception_estimate_own' USING ERRCODE = 'MB049';
      END IF;
      NEW.accepted_by := OLD.accepted_by;
      NEW.accepted_email := OLD.accepted_email;
      NEW.void_reason := OLD.void_reason;
      NEW.photos_none_reason := OLD.photos_none_reason;
    ELSE
      -- The database's owner, or an erasure (R16): the marks' notes, who accepted, their address and why it was voided may only be emptied.
      NEW.damages := CASE WHEN NEW.damages = app.without_key(OLD.damages, 'note') THEN NEW.damages ELSE OLD.damages END;
      NEW.promised_at := OLD.promised_at;
      NEW.accepted_by := CASE WHEN NEW.accepted_by IS NOT NULL THEN OLD.accepted_by END;
      NEW.accepted_email := CASE WHEN NEW.accepted_email IS NOT NULL THEN OLD.accepted_email END;
      NEW.void_reason := CASE WHEN NEW.void_reason IS NOT NULL THEN OLD.void_reason END;
      NEW.photos_none_reason := CASE WHEN NEW.photos_none_reason IS NOT NULL THEN OLD.photos_none_reason END;
    END IF;
    -- It keeps its number, date, customer, drawing and copies, and what was accepted (R14); erasure may only empty the name's copy.
    NEW.step := OLD.step;
    NEW.customer_id := OLD.customer_id;
    NEW.damage_drawing := OLD.damage_drawing;
    NEW.number := OLD.number;
    NEW.received_at := OLD.received_at;
    NEW.plate_snapshot := OLD.plate_snapshot;
    NEW.customer_snapshot := CASE WHEN NEW.customer_snapshot IS NOT NULL THEN OLD.customer_snapshot END;
    NEW.accepted_via := OLD.accepted_via;
    NEW.accepted_staff_id := OLD.accepted_staff_id;
    NEW.accepted_at := OLD.accepted_at;
    NEW.terms_version := OLD.terms_version;
    NEW.terms_text := OLD.terms_text;
    NEW.notice_version := OLD.notice_version;
    NEW.voided_at := OLD.voided_at;
    NEW.voided_by := OLD.voided_by;
    RETURN NEW;
  END IF;
  -- Received from the acceptance, the last step (R8, F2-H): the steps before it are checked below as for any later step.
  IF NEW.status <> 'draft' THEN
    NEW.step := 8;
  END IF;
  -- A draft's save or receiving and its photos' sends one at a time (app.hold_reception), so neither misses the other.
  IF TG_OP = 'UPDATE' THEN
    PERFORM app.hold_reception(NEW.id);
  END IF;
  -- Receiving holds the vehicle, then whoever owns it once held: neither a delivery reopened nor an erasure slips in between (docs/f3.md, R7, R8).
  IF NEW.status <> 'draft' THEN
    PERFORM 1 FROM public.vehicles v WHERE v.shop_id = NEW.shop_id AND v.id = NEW.vehicle_id FOR SHARE;
    PERFORM 1 FROM public.customers c WHERE c.shop_id = NEW.shop_id
      AND c.id = (SELECT v.customer_id FROM public.vehicles v WHERE v.shop_id = NEW.shop_id AND v.id = NEW.vehicle_id) FOR SHARE;
    in_shop := app.open_order_of(NEW.shop_id, NEW.vehicle_id, NULL);
    IF in_shop IS NOT NULL THEN
      RAISE EXCEPTION 'vehicle_in_shop' USING ERRCODE = 'MB061', DETAIL = app.order_name(in_shop);
    END IF;
  END IF;
  SELECT v.customer_id, c.erased_at IS NOT NULL, v.plate, v.type INTO owner_id, erased, car_plate, car_type
  FROM public.vehicles v JOIN public.customers c ON c.shop_id = v.shop_id AND c.id = v.customer_id
  WHERE v.shop_id = NEW.shop_id AND v.id = NEW.vehicle_id;
  -- No such vehicle in the row's shop: a foreign key's refusal, or row security's when the row names another shop.
  IF NOT FOUND AND NEW.shop_id = coalesce(app.shop_id(), NEW.shop_id) THEN
    RAISE EXCEPTION 'reception_vehicle' USING ERRCODE = 'foreign_key_violation',
      CONSTRAINT = 'receptions_shop_id_vehicle_id_fkey';
  END IF;
  -- The vehicle and the customer before any later step (R8, F2-F5); a restart reaches step 2 at most, the report being required (F2-H3).
  IF TG_OP = 'UPDATE' AND NEW.step > 2 AND OLD.step < 2 THEN
    RAISE EXCEPTION 'reception_step_order' USING ERRCODE = 'MB033';
  END IF;
  -- A move writes a step already reached or the next one, as the screen offers them (F2-I3).
  IF moving AND asked > OLD.step + 1 THEN
    RAISE EXCEPTION 'reception_step_order' USING ERRCODE = 'MB033';
  END IF;
  -- The customer is the vehicle's owner; an erased one lets the vehicle be confirmed, and nothing past it (MB029).
  NEW.customer_id := owner_id;
  IF erased AND (greatest(asked, NEW.step) >= 2 OR NEW.status <> 'draft') THEN
    RAISE EXCEPTION 'customer_erased' USING ERRCODE = 'MB029';
  END IF;
  -- Step 5's marks (F2-G) are on the drawing of the vehicle's type; saved ones that no longer fit it stay on theirs until they change.
  IF NEW.damages IS NULL THEN
    NEW.damage_drawing := NULL;
  ELSIF app.damages_ok(app.damage_drawing(car_type), NEW.damages, CASE WHEN TG_OP = 'UPDATE' THEN OLD.damages END) THEN
    NEW.damage_drawing := app.damage_drawing(car_type);
  ELSIF TG_OP = 'UPDATE' AND OLD.damage_drawing IS NOT NULL AND NEW.damages = OLD.damages THEN
    NEW.damage_drawing := OLD.damage_drawing;
  ELSE
    RAISE EXCEPTION 'reception_damages' USING ERRCODE = 'check_violation', CONSTRAINT = 'receptions_damages';
  END IF;
  -- A mark taken out takes its photo with it (R9); the files wait in their queue.
  IF TG_OP = 'UPDATE' AND NEW.damages IS DISTINCT FROM OLD.damages THEN
    DELETE FROM public.reception_photos p
    WHERE p.shop_id = NEW.shop_id AND p.reception_id = NEW.id AND p.slot = 'damage'
      AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(coalesce(NEW.damages, '[]'::jsonb)) AS m
                      WHERE m ->> 'zone' = p.zone);
  END IF;
  due := CASE WHEN moving THEN 0 WHEN NEW.status <> 'draft' THEN 8 ELSE asked END;
  -- Steps 3 and 4 are required (R8, F2-H3): the report, then the mileage or its «none» and the level or its «none».
  IF NEW.reported IS NULL AND due >= 3 THEN
    RAISE EXCEPTION 'reception_report_missing' USING ERRCODE = 'MB038';
  END IF;
  IF ((NEW.odometer_km IS NULL AND NOT NEW.odometer_unreadable) OR (NEW.fuel IS NULL AND NOT NEW.fuel_unreadable))
     AND due >= 4 THEN
    RAISE EXCEPTION 'reception_reading_missing' USING ERRCODE = 'MB039';
  END IF;
  -- Step 5 is required (R8, F2-G2): no draft reaches it or goes past it with nothing recorded, and none is received with no mark on the drawing it has now.
  IF (NEW.damages IS NULL AND due >= 5)
     OR (NEW.status <> 'draft' AND NEW.damages <> '[]'::jsonb
         AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(NEW.damages) AS m
                         WHERE m ->> 'zone' = ANY (app.damage_zones(app.damage_drawing(car_type))))) THEN
    RAISE EXCEPTION 'reception_damages_missing' USING ERRCODE = 'MB034';
  END IF;
  -- Step 6 is required (R8, F2-H3): something left, or «No deja nada» (an empty list).
  IF NEW.belongings IS NULL AND due >= 6 THEN
    RAISE EXCEPTION 'reception_belongings_missing' USING ERRCODE = 'MB040';
  END IF;
  -- Step 7 (R8, F2-I): «No se pudieron tomar fotos» and its reason with no photo in the draft, or the five guided ones, passing it or receiving; a draft may lack it again.
  IF NEW.status = 'draft' AND NEW.photos_none_reason IS NOT NULL
     AND EXISTS (SELECT 1 FROM public.reception_photos p WHERE p.shop_id = NEW.shop_id AND p.reception_id = NEW.id) THEN
    RAISE EXCEPTION 'reception_photos_both' USING ERRCODE = 'MB042';
  END IF;
  IF NEW.photos_none_reason IS NULL
     AND (NEW.status <> 'draft'
          OR (NEW.step >= 7 AND (TG_OP = 'INSERT' OR OLD.step < 7)))
     AND (SELECT count(*) FROM public.reception_photos p
          WHERE p.shop_id = NEW.shop_id AND p.reception_id = NEW.id
            AND p.slot IN ('front', 'back', 'left', 'right', 'dashboard')) < 5 THEN
    RAISE EXCEPTION 'reception_photos_missing' USING ERRCODE = 'MB041';
  END IF;
  IF NEW.status = 'draft' THEN
    NEW.number := NULL;
    NEW.received_at := NULL;
    NEW.plate_snapshot := NULL;
    NEW.customer_snapshot := NULL;
    -- Only receiving writes the acceptance; the estimated date comes after it (F2-J3).
    NEW.promised_at := NULL;
    NEW.accepted_via := NULL;
    NEW.accepted_by := NULL;
    NEW.accepted_email := NULL;
    NEW.accepted_staff_id := NULL;
    NEW.accepted_at := NULL;
    NEW.terms_version := NULL;
    NEW.terms_text := NULL;
    NEW.notice_version := NULL;
  ELSE
    NEW.accepted_email := NULL;
    -- Receiving sets no date, and accepts the text that names none (F2-J3): 1.0 promised one.
    IF NEW.promised_at IS NOT NULL THEN
      RAISE EXCEPTION 'reception_estimate_own' USING ERRCODE = 'MB049';
    END IF;
    IF NEW.terms_version = '1.0' THEN
      RAISE EXCEPTION 'reception_terms_version' USING ERRCODE = 'check_violation', CONSTRAINT = 'receptions_terms_version';
    END IF;
    -- At the counter, by the member receiving it on the customer's behalf (amendment 1; the database's owner, no member, names one); or, the customer not there, pending their acceptance through the link (F2-J3), whose name and time are the customer's to write.
    IF NEW.accepted_via IS DISTINCT FROM 'link' THEN
      IF NEW.notice_version IS NULL OR NEW.notice_version = '1.0' THEN
        RAISE EXCEPTION 'reception_notice_version' USING ERRCODE = 'check_violation', CONSTRAINT = 'receptions_notice_version';
      END IF;
      NEW.accepted_via := 'counter';
      NEW.accepted_staff_id := coalesce(app.profile_id(), NEW.accepted_staff_id);
      NEW.accepted_at := now();
    ELSE
      -- Its code goes to the customer's email (MB050, F2-J4's contract).
      IF app.customer_has_email(NEW.shop_id, owner_id) IS FALSE THEN
        RAISE EXCEPTION 'customer_email_missing' USING ERRCODE = 'MB050';
      END IF;
      NEW.accepted_by := NULL;
      NEW.accepted_staff_id := NULL;
      NEW.accepted_at := NULL;
      NEW.notice_version := NULL;
    END IF;
    NEW.number := app.next_reception_number(NEW.shop_id);
    NEW.received_at := now();
    NEW.plate_snapshot := car_plate;
    NEW.customer_snapshot := (SELECT jsonb_build_object('name', c.name, 'kind', c.kind)
                              FROM public.customers c WHERE c.shop_id = NEW.shop_id AND c.id = owner_id);
  END IF;
  RETURN NEW;
END
$$;
CREATE OR REPLACE TRIGGER receptions_guard BEFORE INSERT OR UPDATE ON public.receptions
  FOR EACH ROW EXECUTE FUNCTION app.receptions_guard();

-- A reception received is its customer's and vehicle's line; a staff action on one (saved over another's, corrected, voided, a draft discarded, expired or erased) is the shop's record's (F2-H3); none when its shop goes.
CREATE OR REPLACE FUNCTION app.receptions_log() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
  AS $$
DECLARE
  changed text;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    -- «Guardar lo mío» (F2-F2): the server says so; only a save over someone else's counts, with what it changed.
    IF current_setting('app.replacing', true) = 'on' AND OLD.status = 'draft' AND NEW.status = 'draft'
       AND NEW.updated_by IS NOT NULL AND OLD.updated_by IS DISTINCT FROM NEW.updated_by THEN
      changed := concat_ws(',',
        CASE WHEN (NEW.brought_by_name, NEW.brought_by_phone) IS DISTINCT FROM (OLD.brought_by_name, OLD.brought_by_phone)
             THEN 'brought_by' END,
        CASE WHEN NEW.reported IS DISTINCT FROM OLD.reported THEN 'reported' END,
        CASE WHEN (NEW.odometer_km, NEW.odometer_unreadable) IS DISTINCT FROM (OLD.odometer_km, OLD.odometer_unreadable)
             THEN 'odometer' END,
        CASE WHEN (NEW.fuel, NEW.fuel_unreadable) IS DISTINCT FROM (OLD.fuel, OLD.fuel_unreadable) THEN 'fuel' END,
        CASE WHEN NEW.damages IS DISTINCT FROM OLD.damages THEN 'damages' END,
        CASE WHEN NEW.belongings IS DISTINCT FROM OLD.belongings OR NEW.belongings_note IS DISTINCT FROM OLD.belongings_note
             THEN 'belongings' END);
      IF changed <> '' THEN
        INSERT INTO public.membership_events (shop_id, actor_id, action, vehicle_id, detail)
        VALUES (NEW.shop_id, app.profile_id(), 'reception.replaced', NEW.vehicle_id, changed);
      END IF;
    END IF;
    -- A conflict's copy of what was typed ends with the draft (reception_conflicts); the customer saw its photos (F2-I).
    IF OLD.status = 'draft' AND NEW.status <> 'draft' THEN
      DELETE FROM public.reception_conflicts c WHERE c.shop_id = NEW.shop_id AND c.reception_id = NEW.id;
      UPDATE public.reception_photos p SET seen = true WHERE p.shop_id = NEW.shop_id AND p.reception_id = NEW.id;
      INSERT INTO public.customer_events (shop_id, actor_id, action, customer_id, vehicle_id, reception_id)
      VALUES (NEW.shop_id, app.profile_id(), 'reception.received', NEW.customer_id, NEW.vehicle_id, NEW.id);
    END IF;
    -- Each estimated date set (F2-J3): its reception's history, who and when; a member's change of one already received is the shop's record's too, never its date.
    IF NEW.status <> 'draft' AND NEW.promised_at IS DISTINCT FROM OLD.promised_at AND NEW.promised_at IS NOT NULL THEN
      INSERT INTO public.reception_estimates (shop_id, reception_id, actor_id, estimated_at)
      VALUES (NEW.shop_id, NEW.id, app.profile_id(), NEW.promised_at);
      IF OLD.status = 'received' AND pg_trigger_depth() = 1 AND app.actor_role() IS NOT NULL THEN
        INSERT INTO public.membership_events (shop_id, actor_id, action, vehicle_id, reception_id)
        VALUES (NEW.shop_id, app.profile_id(), 'reception.estimated', NEW.vehicle_id, NEW.id);
      END IF;
    END IF;
    -- A member's correction (F2-H2, R12): each part it changed, from what to what, then the shop's record names the fields, as «Guardar lo mío».
    IF OLD.status = 'received' AND NEW.status = 'received' AND pg_trigger_depth() = 1 AND app.actor_role() IS NOT NULL THEN
      INSERT INTO public.reception_corrections (shop_id, reception_id, actor_id, part, before, after, phone_before, phone_after)
        SELECT NEW.shop_id, NEW.id, app.profile_id(), p.part, p.was, p.now, p.phone_was, p.phone_now
        FROM (VALUES
          ('brought_by', (NEW.brought_by_name, NEW.brought_by_phone) IS DISTINCT FROM (OLD.brought_by_name, OLD.brought_by_phone),
           jsonb_build_object('name', OLD.brought_by_name), jsonb_build_object('name', NEW.brought_by_name),
           OLD.brought_by_phone, NEW.brought_by_phone),
          ('reported', NEW.reported IS DISTINCT FROM OLD.reported,
           jsonb_build_object('reported', OLD.reported), jsonb_build_object('reported', NEW.reported), NULL, NULL),
          ('reading', (NEW.odometer_km, NEW.odometer_unreadable, NEW.fuel, NEW.fuel_unreadable)
                      IS DISTINCT FROM (OLD.odometer_km, OLD.odometer_unreadable, OLD.fuel, OLD.fuel_unreadable),
           jsonb_build_object('odometer_km', OLD.odometer_km, 'odometer_unreadable', OLD.odometer_unreadable,
                              'fuel', OLD.fuel, 'fuel_unreadable', OLD.fuel_unreadable),
           jsonb_build_object('odometer_km', NEW.odometer_km, 'odometer_unreadable', NEW.odometer_unreadable,
                              'fuel', NEW.fuel, 'fuel_unreadable', NEW.fuel_unreadable), NULL, NULL),
          ('damages', NEW.damages IS DISTINCT FROM OLD.damages,
           jsonb_build_object('damages', OLD.damages), jsonb_build_object('damages', NEW.damages), NULL, NULL),
          ('belongings', (NEW.belongings, NEW.belongings_note) IS DISTINCT FROM (OLD.belongings, OLD.belongings_note),
           jsonb_build_object('belongings', OLD.belongings, 'note', OLD.belongings_note),
           jsonb_build_object('belongings', NEW.belongings, 'note', NEW.belongings_note), NULL, NULL)
        ) AS p (part, changed, was, now, phone_was, phone_now)
        WHERE p.changed;
      changed := concat_ws(',',
        CASE WHEN (NEW.brought_by_name, NEW.brought_by_phone) IS DISTINCT FROM (OLD.brought_by_name, OLD.brought_by_phone)
             THEN 'brought_by' END,
        CASE WHEN NEW.reported IS DISTINCT FROM OLD.reported THEN 'reported' END,
        CASE WHEN (NEW.odometer_km, NEW.odometer_unreadable) IS DISTINCT FROM (OLD.odometer_km, OLD.odometer_unreadable)
             THEN 'odometer' END,
        CASE WHEN (NEW.fuel, NEW.fuel_unreadable) IS DISTINCT FROM (OLD.fuel, OLD.fuel_unreadable) THEN 'fuel' END,
        CASE WHEN NEW.damages IS DISTINCT FROM OLD.damages THEN 'damages' END,
        CASE WHEN NEW.belongings IS DISTINCT FROM OLD.belongings OR NEW.belongings_note IS DISTINCT FROM OLD.belongings_note
             THEN 'belongings' END);
      IF changed <> '' THEN
        INSERT INTO public.membership_events (shop_id, actor_id, action, vehicle_id, reception_id, detail)
        VALUES (NEW.shop_id, app.profile_id(), 'reception.corrected', NEW.vehicle_id, NEW.id, changed);
      END IF;
    END IF;
    -- Who voided it, never why: the reason is its page's (F2-H3).
    IF OLD.status = 'received' AND NEW.status = 'voided' THEN
      INSERT INTO public.membership_events (shop_id, actor_id, action, vehicle_id, reception_id)
      VALUES (NEW.shop_id, app.profile_id(), 'reception.voided', NEW.vehicle_id, NEW.id);
      -- Its link's sessions end (R10): marked, so the daily job takes their hashes (F2-K2).
      UPDATE public.link_sessions s SET ended_at = now()
      FROM public.reception_links l
      WHERE l.shop_id = NEW.shop_id AND l.reception_id = NEW.id AND s.shop_id = l.shop_id AND s.link_id = l.id AND s.ended_at IS NULL;
    END IF;
  ELSIF OLD.status = 'draft' AND EXISTS (SELECT 1 FROM public.shops s WHERE s.id = OLD.shop_id) THEN
    -- An erased customer's draft names no vehicle: beside the erasure's line, its plate would say whose (R16, F2-K).
    INSERT INTO public.membership_events (shop_id, actor_id, action, vehicle_id)
    SELECT OLD.shop_id, app.profile_id(), a.action, CASE WHEN a.action <> 'reception.erased' THEN OLD.vehicle_id END
    FROM (SELECT CASE WHEN app.job_kind() = 'reception_drafts' THEN 'reception.expired'
                      WHEN pg_trigger_depth() > 1 THEN 'reception.erased' ELSE 'reception.discarded' END AS action) a;
  END IF;
  RETURN NULL;
END
$$;
CREATE OR REPLACE TRIGGER receptions_log AFTER UPDATE OR DELETE ON public.receptions
  FOR EACH ROW EXECUTE FUNCTION app.receptions_log();

-- What a save without scripts typed when another save came first (F2-F2): its person's alone, in the roles that receive.
GRANT SELECT (shop_id, reception_id, profile_id, step, typed, created_at),
  INSERT (shop_id, reception_id, step, typed), UPDATE (step, typed), DELETE
  ON public.reception_conflicts TO app_user;
DROP POLICY IF EXISTS reception_conflicts_own ON public.reception_conflicts;
CREATE POLICY reception_conflicts_own ON public.reception_conflicts
  FOR ALL TO app_user
  USING (shop_id = (SELECT app.shop_id()) AND profile_id = (SELECT app.profile_id())
         AND (SELECT app.actor_role()) IN ('owner', 'admin', 'reception'))
  WITH CHECK (shop_id = (SELECT app.shop_id()) AND profile_id = (SELECT app.profile_id())
              AND (SELECT app.actor_role()) IN ('owner', 'admin', 'reception'));

-- The person and the date are the database's; no copy for a reception no longer a draft, read under a lock a receive waits on.
CREATE OR REPLACE FUNCTION app.reception_conflicts_guard() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
  AS $$
DECLARE
  st public.reception_status;
BEGIN
  NEW.profile_id := coalesce(app.profile_id(), NEW.profile_id);
  NEW.created_at := now();
  SELECT r.status INTO st FROM public.receptions r
  WHERE r.shop_id = app.shop_id() AND NEW.shop_id = app.shop_id() AND r.id = NEW.reception_id
  FOR SHARE;
  -- Received meanwhile: the receive took those there; any other row is the policy's and the key's to refuse.
  IF FOUND AND st <> 'draft' THEN
    RETURN NULL;
  END IF;
  RETURN NEW;
END
$$;
CREATE OR REPLACE TRIGGER reception_conflicts_guard BEFORE INSERT OR UPDATE ON public.reception_conflicts
  FOR EACH ROW EXECUTE FUNCTION app.reception_conflicts_guard();

-- The customer's link (F2-J, R10): who receives makes and revokes it; the database dates it, gives it 30 days and replaces the live one.
GRANT SELECT (shop_id, id, reception_id, created_by, created_at, expires_at, revoked_at, revoked_by, locked_at),
  INSERT (shop_id, reception_id, token_hash), UPDATE (revoked_at) ON public.reception_links TO app_user;
DROP POLICY IF EXISTS reception_links_senders ON public.reception_links;
CREATE POLICY reception_links_senders ON public.reception_links
  FOR ALL TO app_user
  USING (shop_id = (SELECT app.shop_id()) AND (SELECT app.actor_role()) IN ('owner', 'admin', 'reception'))
  WITH CHECK (shop_id = (SELECT app.shop_id()) AND (SELECT app.actor_role()) IN ('owner', 'admin', 'reception'));

-- Whether a customer has an email, the link's code's address (MB050, F2-J4's contract): to who makes links in their own shop, or with no shop set; else null.
CREATE OR REPLACE FUNCTION app.customer_has_email(shop uuid, customer uuid) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  AS $$
  SELECT CASE WHEN app.shop_id() IS NULL OR (shop = app.shop_id() AND app.actor_role() IN ('owner', 'admin', 'reception'))
    THEN EXISTS (SELECT 1 FROM public.customers c WHERE c.shop_id = shop AND c.id = customer AND c.email IS NOT NULL) END
  $$;

-- Wrong codes in a row that lock a link, over all its codes (F2-J5): only a new link opens again.
CREATE OR REPLACE FUNCTION app.link_wrong_codes() RETURNS int
  LANGUAGE sql IMMUTABLE SET search_path = '' AS $$ SELECT 10 $$;
-- As the caller: a link only for a received reception whose customer is not erased and has an email (MB047, MB029, MB050); revoked once, by whom and when, nothing else.
CREATE OR REPLACE FUNCTION app.reception_links_guard() RETURNS trigger
  LANGUAGE plpgsql SET search_path = ''
  AS $$
DECLARE
  r record;
  wrong smallint;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    -- A code's count (app.link_code_check; no other role may write it): the tenth locks the link, and a lock never lifts.
    IF NEW.revoked_at IS NOT DISTINCT FROM OLD.revoked_at
       AND (NEW.wrong_codes, NEW.locked_at) IS DISTINCT FROM (OLD.wrong_codes, OLD.locked_at) THEN
      wrong := NEW.wrong_codes;
      NEW := OLD;
      IF OLD.locked_at IS NULL THEN
        NEW.wrong_codes := wrong;
        NEW.locked_at := CASE WHEN wrong >= app.link_wrong_codes() THEN now() END;
      END IF;
      RETURN NEW;
    END IF;
    IF OLD.revoked_at IS NOT NULL OR NEW.revoked_at IS NULL THEN
      RAISE EXCEPTION 'reception_link_not_allowed' USING ERRCODE = 'MB047';
    END IF;
    NEW := OLD;
    NEW.revoked_at := now();
    NEW.revoked_by := app.profile_id();
    RETURN NEW;
  END IF;
  NEW.id := gen_random_uuid();
  NEW.created_by := app.profile_id();
  NEW.created_at := now();
  NEW.expires_at := now() + interval '30 days';
  NEW.revoked_at := NULL;
  NEW.revoked_by := NULL;
  NEW.wrong_codes := 0;
  NEW.locked_at := NULL;
  PERFORM app.hold_reception(NEW.reception_id);
  SELECT x.status, x.customer_id, c.erased_at IS NOT NULL AS erased INTO r
  FROM public.receptions x JOIN public.customers c ON c.shop_id = x.shop_id AND c.id = x.customer_id
  WHERE x.shop_id = NEW.shop_id AND x.id = NEW.reception_id;
  IF NOT FOUND THEN
    RETURN NEW;
  END IF;
  IF r.erased THEN
    RAISE EXCEPTION 'customer_erased' USING ERRCODE = 'MB029';
  END IF;
  IF r.status <> 'received' THEN
    RAISE EXCEPTION 'reception_link_not_allowed' USING ERRCODE = 'MB047';
  END IF;
  -- Null to a mechanic or another shop: their policy refuses them.
  IF app.customer_has_email(NEW.shop_id, r.customer_id) IS FALSE THEN
    RAISE EXCEPTION 'customer_email_missing' USING ERRCODE = 'MB050';
  END IF;
  -- One live link a reception: the one before ends now.
  UPDATE public.reception_links l SET revoked_at = now()
  WHERE l.shop_id = NEW.shop_id AND l.reception_id = NEW.reception_id AND l.revoked_at IS NULL;
  RETURN NEW;
END
$$;
CREATE OR REPLACE TRIGGER reception_links_guard BEFORE INSERT OR UPDATE ON public.reception_links
  FOR EACH ROW EXECUTE FUNCTION app.reception_links_guard();
-- A link revoked or replaced ends its sessions: marked, so the daily job takes their hashes (F2-K2).
CREATE OR REPLACE FUNCTION app.reception_links_ended() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
  AS $$
BEGIN
  UPDATE public.link_sessions s SET ended_at = now()
  WHERE s.shop_id = NEW.shop_id AND s.link_id = NEW.id AND s.ended_at IS NULL;
  RETURN NULL;
END
$$;
CREATE OR REPLACE TRIGGER reception_links_ended AFTER UPDATE ON public.reception_links
  FOR EACH ROW WHEN (OLD.revoked_at IS NULL AND NEW.revoked_at IS NOT NULL) EXECUTE FUNCTION app.reception_links_ended();

-- RECEIPT_TRIES_PER_IP, the server's own (tests/db/reception-links.test.ts keeps them equal): links tried and not found, an hour.
CREATE OR REPLACE FUNCTION app.link_tries_per_ip() RETURNS int
  LANGUAGE sql IMMUTABLE SET search_path = '' AS $$ SELECT 30 $$;
-- How many links one IP's hash tried and missed since then: app_guest reads no row itself.
CREATE OR REPLACE FUNCTION app.link_tries_since(ip text, since timestamptz) RETURNS int
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  AS $$ SELECT count(*)::int FROM public.link_tries t WHERE t.ip_hash = ip AND t.created_at > since $$;
-- Past the limit every link is refused (MB046), found or not; one not found counts a try.
CREATE OR REPLACE FUNCTION app.link_try(ip text, hit boolean) RETURNS void
  LANGUAGE plpgsql SET search_path = ''
  AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('link_tries:' || ip));
  IF (SELECT count(*) FROM public.link_tries t WHERE t.ip_hash = ip AND t.created_at > now() - interval '1 hour')
     >= app.link_tries_per_ip() THEN
    RAISE EXCEPTION 'link_try_limit' USING ERRCODE = 'MB046';
  END IF;
  IF NOT hit THEN
    INSERT INTO public.link_tries (ip_hash) VALUES (ip);
  END IF;
END
$$;
-- The reception a live link opens: received or voided, its customer not erased, not revoked, within its 30 days.
CREATE OR REPLACE FUNCTION app.link_reception(link_hash text) RETURNS TABLE (shop_id uuid, reception_id uuid)
  LANGUAGE sql STABLE SET search_path = ''
  AS $$
  SELECT l.shop_id, l.reception_id
  FROM public.reception_links l
  JOIN public.receptions r ON r.shop_id = l.shop_id AND r.id = l.reception_id
  JOIN public.customers c ON c.shop_id = r.shop_id AND c.id = r.customer_id
  WHERE l.token_hash = link_hash AND l.revoked_at IS NULL AND l.expires_at > now()
    AND r.status IN ('received', 'voided') AND c.erased_at IS NULL
  $$;
-- The server's key for Storage, kept as its hash for two minutes once a counted try found its link (up to 100 expired ones leave with it); the token never reaches Storage.
CREATE OR REPLACE FUNCTION app.link_file_key(link_hash text, key_hash text) RETURNS void
  LANGUAGE sql SET search_path = ''
  AS $$
  WITH due AS MATERIALIZED (
    SELECT k.key_hash FROM public.link_file_keys k WHERE k.expires_at < now()
    ORDER BY k.expires_at LIMIT 100 FOR UPDATE SKIP LOCKED)
  DELETE FROM public.link_file_keys k USING due WHERE k.key_hash = due.key_hash;
  INSERT INTO public.link_file_keys (key_hash, link_hash, expires_at) VALUES (key_hash, link_hash, now() + interval '2 minutes');
  $$;
-- What the page showed, for the customer's «Acepto» (F2-J3): every save counts a revision, a received reception's photos are only ever added, and its vehicle is read as it is now.
CREATE OR REPLACE FUNCTION app.receipt_seen(shop uuid, reception uuid) RETURNS text
  LANGUAGE sql STABLE SET search_path = ''
  AS $$
  SELECT r.revision || '.' || (SELECT count(*) FROM public.reception_photos p WHERE p.shop_id = shop AND p.reception_id = reception)
         || '.' || md5(row(v.plate, v.no_plate, v.type, v.make_id, v.make_other, v.model_id, v.model_other, v.year, v.color)::text)
  FROM public.receptions r
  JOIN public.vehicles v ON v.shop_id = r.shop_id AND v.id = r.vehicle_id
  WHERE r.shop_id = shop AND r.id = reception
  $$;
-- The link's own layer (F2-J4, R10): a code by email before the page, then a session in one browser, 30 minutes or 7 days; F4's quotes reuse it.

-- LINK_CODES_PER_HOUR, the server's own (tests/db/link-codes.test.ts keeps them equal): codes sent for one link in an hour, one a minute.
CREATE OR REPLACE FUNCTION app.link_codes_per_hour() RETURNS int
  LANGUAGE sql IMMUTABLE SET search_path = '' AS $$ SELECT 5 $$;
-- And in a day of Costa Rica's (F2-J5): the customer's inbox and the emails' shared quota.
CREATE OR REPLACE FUNCTION app.link_codes_per_day() RETURNS int
  LANGUAGE sql IMMUTABLE SET search_path = '' AS $$ SELECT 20 $$;
-- How old a session's code may be for what binds (F2-J5): «Acepto», and F4's approvals.
CREATE OR REPLACE FUNCTION app.link_code_fresh() RETURNS interval
  LANGUAGE sql IMMUTABLE SET search_path = '' AS $$ SELECT interval '30 minutes' $$;
-- CODE_TRIES, the server's own: wrong tries that end a code.
CREATE OR REPLACE FUNCTION app.link_code_tries() RETURNS int
  LANGUAGE sql IMMUTABLE SET search_path = '' AS $$ SELECT 5 $$;
-- An address as a code and a session keep it: its hash, lowercased, never the address.
CREATE OR REPLACE FUNCTION app.email_hash(address text) RETURNS text
  LANGUAGE sql IMMUTABLE SET search_path = ''
  AS $$ SELECT encode(sha256(convert_to(lower(btrim(address)), 'UTF8')), 'hex') $$;
-- A live link's own facts, as app.link_reception finds it: its customer's address now, when its reception was voided, and when wrong codes locked it.
DROP FUNCTION IF EXISTS app.link_open(text);
CREATE FUNCTION app.link_open(link_hash text)
  RETURNS TABLE (shop_id uuid, link_id uuid, reception_id uuid, email text, voided_at timestamptz, locked_at timestamptz)
  LANGUAGE sql STABLE SET search_path = ''
  AS $$
  SELECT l.shop_id, l.id, l.reception_id, c.email, r.voided_at, l.locked_at
  FROM public.reception_links l
  JOIN public.receptions r ON r.shop_id = l.shop_id AND r.id = l.reception_id
  JOIN public.customers c ON c.shop_id = r.shop_id AND c.id = r.customer_id
  WHERE l.token_hash = link_hash AND l.revoked_at IS NULL AND l.expires_at > now()
    AND r.status IN ('received', 'voided') AND c.erased_at IS NULL
  $$;
-- A session lives within its length, until «Salir», for the address its code went to while it is still the customer's, and only if begun after any voiding; a lock ends none.
DROP FUNCTION IF EXISTS app.link_session_live(text, text);
CREATE FUNCTION app.link_session_live(link_hash text, session_hash text)
  RETURNS TABLE (shop_id uuid, link_id uuid, reception_id uuid, email text, fresh boolean)
  LANGUAGE sql STABLE SET search_path = ''
  AS $$
  SELECT o.shop_id, o.link_id, o.reception_id, o.email, s.created_at > now() - app.link_code_fresh()
  FROM app.link_open(link_hash) o
  JOIN public.link_sessions s ON s.shop_id = o.shop_id AND s.link_id = o.link_id
  WHERE s.token_hash = session_hash AND s.ended_at IS NULL AND s.expires_at > now()
    AND o.email IS NOT NULL AND s.email_hash = app.email_hash(o.email)
    AND (o.voided_at IS NULL OR o.voided_at < s.created_at)
  $$;
-- The link's latest code, if it still works: unused, within its 10 minutes, under its tries, sent to the customer's address now.
CREATE OR REPLACE FUNCTION app.link_code_live(shop uuid, link uuid, email text)
  RETURNS TABLE (id uuid, code_hash text, tries smallint, expires_at timestamptz)
  LANGUAGE sql STABLE SET search_path = ''
  AS $$
  SELECT k.id, k.code_hash, k.tries, k.expires_at
  FROM (SELECT * FROM public.link_codes c WHERE c.shop_id = shop AND c.link_id = link AND NOT c.failed
        ORDER BY c.created_at DESC LIMIT 1) k
  WHERE k.used_at IS NULL AND k.expires_at > now() AND k.tries < app.link_code_tries()
    AND email IS NOT NULL AND k.email_hash = app.email_hash(email)
  $$;
-- When the link may send another code, asked at a moment: a minute after the last one, an hour after the fifth last within the hour, and at Costa Rica's midnight after the day's twentieth.
DROP FUNCTION IF EXISTS app.link_code_next(uuid, uuid);
CREATE OR REPLACE FUNCTION app.link_code_next(shop uuid, link uuid, at timestamptz) RETURNS timestamptz
  LANGUAGE sql STABLE SET search_path = ''
  AS $$
  SELECT greatest(
    (SELECT max(c.created_at) + interval '1 minute' FROM public.link_codes c WHERE c.shop_id = shop AND c.link_id = link),
    (SELECT c.created_at + interval '1 hour' FROM public.link_codes c
     WHERE c.shop_id = shop AND c.link_id = link AND c.created_at > at - interval '1 hour'
     ORDER BY c.created_at DESC OFFSET app.link_codes_per_hour() - 1 LIMIT 1),
    (SELECT date_trunc('day', at, 'America/Costa_Rica') + interval '24 hours' FROM public.link_codes c
     WHERE c.shop_id = shop AND c.link_id = link AND c.created_at >= date_trunc('day', at, 'America/Costa_Rica')
     OFFSET app.link_codes_per_day() - 1 LIMIT 1))
  $$;
-- The page before the code (as app_guest): the shop's name and phone, the address masked, whether a code works and when another may go, whether this browser's session lives and its code is recent enough for «Acepto», whether the link is locked; nothing of the reception. A miss counts a try.
DROP FUNCTION IF EXISTS app.link_gate(text, text, text);
CREATE FUNCTION app.link_gate(link_hash text, ip text, session_hash text)
  RETURNS TABLE (shop_name text, shop_phone text, shop_whatsapp boolean, email_masked text, code_until timestamptz,
                 next_code_at timestamptz, session boolean, fresh boolean, locked boolean)
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
  AS $$
DECLARE
  hit record;
  live record;
BEGIN
  SELECT * INTO hit FROM app.link_open(link_hash);
  PERFORM app.link_try(ip, FOUND);
  IF hit.link_id IS NULL THEN
    RETURN;
  END IF;
  SELECT * INTO live FROM app.link_session_live(link_hash, session_hash);
  RETURN QUERY
  SELECT s.name, s.phone, s.phone !~ '^[24]' OR s.landline_whatsapp, app.mask_email(hit.email),
         (SELECT k.expires_at FROM app.link_code_live(hit.shop_id, hit.link_id, hit.email) k WHERE hit.locked_at IS NULL),
         app.link_code_next(hit.shop_id, hit.link_id, now()),
         live.link_id IS NOT NULL, coalesce(live.fresh, false), hit.locked_at IS NOT NULL
  FROM public.shops s WHERE s.id = hit.shop_id;
END
$$;
-- The link held for its codes: one send or check at a time, then its row, locked before any code's as an erasure does; its facts as they are by then.
CREATE OR REPLACE FUNCTION app.link_held(link_hash text, link uuid)
  RETURNS TABLE (shop_id uuid, link_id uuid, reception_id uuid, email text, voided_at timestamptz, locked_at timestamptz)
  LANGUAGE plpgsql SET search_path = ''
  AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('link_codes:' || link::text));
  PERFORM 1 FROM public.reception_links l WHERE l.token_hash = link_hash FOR NO KEY UPDATE;
  RETURN QUERY SELECT * FROM app.link_open(link_hash);
END
$$;
-- «Enviarme el código» (as app_guest): a new code's hash for the customer's address now, within the link's limits and never on a locked one; the server sends it, and says so if it could not. A miss counts a try.
CREATE OR REPLACE FUNCTION app.link_code_new(link_hash text, ip text, code_hash text)
  RETURNS TABLE (answer text, code uuid, email text, shop_name text)
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
  AS $$
DECLARE
  hit record;
  made uuid;
BEGIN
  SELECT * INTO hit FROM app.link_open(link_hash);
  PERFORM app.link_try(ip, FOUND);
  IF hit.link_id IS NULL THEN
    RETURN;
  END IF;
  -- Two sends at once: the second waits for the first, and finds it within the minute.
  SELECT * INTO hit FROM app.link_held(link_hash, hit.link_id);
  IF hit.link_id IS NULL THEN
    RETURN;
  END IF;
  IF hit.locked_at IS NOT NULL THEN
    RETURN QUERY SELECT 'bloqueado', NULL::uuid, NULL::text, s.name FROM public.shops s WHERE s.id = hit.shop_id;
    RETURN;
  END IF;
  IF hit.email IS NULL THEN
    RETURN QUERY SELECT 'sin-correo', NULL::uuid, NULL::text, s.name FROM public.shops s WHERE s.id = hit.shop_id;
    RETURN;
  END IF;
  IF app.link_code_next(hit.shop_id, hit.link_id, now()) > now() THEN
    RETURN QUERY SELECT 'espera', NULL::uuid, NULL::text, s.name FROM public.shops s WHERE s.id = hit.shop_id;
    RETURN;
  END IF;
  INSERT INTO public.link_codes (shop_id, link_id, code_hash, email_hash, created_at, expires_at)
  VALUES (hit.shop_id, hit.link_id, code_hash, app.email_hash(hit.email), now(), now() + interval '10 minutes')
  RETURNING id INTO made;
  RETURN QUERY SELECT 'enviado', made, hit.email, s.name FROM public.shops s WHERE s.id = hit.shop_id;
END
$$;
-- The mail provider refused a code (as app_guest): it never works, and still counts within the limits.
CREATE OR REPLACE FUNCTION app.link_code_failed(link_hash text, code uuid) RETURNS void
  LANGUAGE sql SECURITY DEFINER SET search_path = ''
  AS $$
  UPDATE public.link_codes c SET failed = true
  FROM app.link_open(link_hash) o
  WHERE c.shop_id = o.shop_id AND c.link_id = o.link_id AND c.id = code
  $$;
-- «Confirmar» (as app_guest): the latest code alone, once; a wrong one counts against it, as a try on the link (MB046) and towards its lock; a right one ends that count and starts this browser's session in the place of its last, for 7 days if asked or if that one was. Its last two arguments default for the code deployed before F2-J5.
DROP FUNCTION IF EXISTS app.link_code_check(text, text, text, text);
CREATE OR REPLACE FUNCTION app.link_code_check(link_hash text, ip text, code_hash text, session_hash text,
                                               remember boolean DEFAULT false, current_hash text DEFAULT NULL) RETURNS text
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
  AS $$
DECLARE
  hit record;
  k record;
  kept boolean;
BEGIN
  SELECT * INTO hit FROM app.link_open(link_hash);
  PERFORM app.link_try(ip, FOUND);
  IF hit.link_id IS NULL THEN
    RETURN NULL;
  END IF;
  -- Two «Confirmar» at once: the second waits for the first, and finds the code used.
  SELECT * INTO hit FROM app.link_held(link_hash, hit.link_id);
  IF hit.link_id IS NULL THEN
    RETURN NULL;
  END IF;
  IF hit.locked_at IS NOT NULL THEN
    RETURN 'bloqueado';
  END IF;
  SELECT * INTO k FROM app.link_code_live(hit.shop_id, hit.link_id, hit.email);
  IF k.id IS NULL THEN
    RETURN 'vencido';
  END IF;
  IF k.code_hash IS DISTINCT FROM code_hash THEN
    UPDATE public.link_codes c SET tries = c.tries + 1 WHERE c.shop_id = hit.shop_id AND c.id = k.id;
    INSERT INTO public.link_tries (ip_hash) VALUES (ip);
    UPDATE public.reception_links l SET wrong_codes = l.wrong_codes + 1
    WHERE l.shop_id = hit.shop_id AND l.id = hit.link_id RETURNING l.locked_at INTO hit.locked_at;
    RETURN CASE WHEN hit.locked_at IS NOT NULL THEN 'bloqueado'
                WHEN k.tries + 1 >= app.link_code_tries() THEN 'agotado' ELSE 'mal' END;
  END IF;
  UPDATE public.link_codes c SET used_at = now() WHERE c.shop_id = hit.shop_id AND c.id = k.id;
  UPDATE public.reception_links l SET wrong_codes = 0
  WHERE l.shop_id = hit.shop_id AND l.id = hit.link_id AND l.wrong_codes > 0;
  kept := coalesce(remember, false)
    OR EXISTS (SELECT 1 FROM app.link_session_live(link_hash, current_hash) o
               JOIN public.link_sessions s ON s.shop_id = o.shop_id AND s.token_hash = current_hash
               WHERE s.remembered);
  UPDATE public.link_sessions s SET ended_at = now()
  WHERE s.shop_id = hit.shop_id AND s.link_id = hit.link_id AND s.token_hash = current_hash AND s.ended_at IS NULL;
  INSERT INTO public.link_sessions (shop_id, link_id, token_hash, email_hash, created_at, expires_at, remembered)
  VALUES (hit.shop_id, hit.link_id, session_hash, app.email_hash(hit.email), now(),
          -- Never past its link's own end (F2-K2).
          least(now() + CASE WHEN kept THEN interval '168 hours' ELSE interval '30 minutes' END,
                (SELECT l.expires_at FROM public.reception_links l WHERE l.shop_id = hit.shop_id AND l.id = hit.link_id)), kept);
  RETURN CASE WHEN kept THEN 'recordado' ELSE 'ok' END;
END
$$;
-- «Salir» (as app_guest): this browser's session on this link ends now.
CREATE OR REPLACE FUNCTION app.link_session_end(link_hash text, session_hash text) RETURNS void
  LANGUAGE sql SECURITY DEFINER SET search_path = ''
  AS $$
  UPDATE public.link_sessions s SET ended_at = now()
  FROM public.reception_links l
  WHERE l.token_hash = link_hash AND s.shop_id = l.shop_id AND s.link_id = l.id
    AND s.token_hash = session_hash AND s.ended_at IS NULL
  $$;
-- What the customer's link shows, signed out (R10): the receipt's fields alone, never the identification, an email, notes, a phone but the shop's, or another vehicle; whether it waits for their «Acepto» (F2-J3).
CREATE OR REPLACE FUNCTION app.link_receipt(shop uuid, reception uuid, link_hash text)
  RETURNS TABLE (shop_name text, shop_phone text, number int, status public.reception_status, received_at timestamptz,
                 voided_at timestamptz, plate text, no_plate boolean, vehicle_type public.vehicle_type, make text, model text,
                 year smallint, color public.vehicle_color, reported text, odometer_km int,
                 odometer_unreadable boolean, fuel smallint, fuel_unreadable boolean, damage_drawing text, damages jsonb,
                 belongings jsonb, belongings_note text, photos_none_reason text, promised_at timestamptz,
                 accepted_via public.reception_acceptance, accepted_by text, accepted_at timestamptz, terms_version text,
                 terms_text text, expires_at timestamptz, corrected jsonb, photos jsonb, shop_whatsapp boolean,
                 estimate_set_at timestamptz, pending boolean, seen text)
  LANGUAGE sql STABLE SET search_path = ''
  AS $$
  SELECT s.name, s.phone, r.number, r.status, r.received_at, r.voided_at, coalesce(r.plate_snapshot, v.plate), v.no_plate,
         v.type, coalesce(mk.name, v.make_other), coalesce(md.name, v.model_other), v.year, v.color,
         r.reported, r.odometer_km, r.odometer_unreadable, r.fuel, r.fuel_unreadable, r.damage_drawing, r.damages,
         r.belongings, r.belongings_note, r.photos_none_reason,
         CASE WHEN r.status <> 'voided' THEN r.promised_at END, r.accepted_via, r.accepted_by, r.accepted_at,
         r.terms_version, r.terms_text, l.expires_at,
         coalesce((SELECT jsonb_object_agg(k.part, k.at) FROM (
                     SELECT c.part, max(c.created_at) AS at FROM public.reception_corrections c
                     WHERE c.shop_id = r.shop_id AND c.reception_id = r.id
                     GROUP BY c.part) AS k), '{}'),
         coalesce((SELECT jsonb_agg(jsonb_build_object('id', p.id, 'slot', p.slot, 'zone', p.zone, 'caption', p.caption,
                                                       'thumb_path', p.thumb_path, 'seen', p.seen)
                                    ORDER BY p.created_at, p.id)
                   FROM public.reception_photos p WHERE p.shop_id = r.shop_id AND p.reception_id = r.id), '[]'),
         s.phone !~ '^[24]' OR s.landline_whatsapp,
         CASE WHEN r.status <> 'voided' THEN (SELECT max(e.created_at) FROM public.reception_estimates e
                                              WHERE e.shop_id = r.shop_id AND e.reception_id = r.id) END,
         r.status = 'received' AND r.accepted_via = 'link' AND r.accepted_at IS NULL,
         app.receipt_seen(r.shop_id, r.id)
  FROM public.receptions r
  JOIN public.shops s ON s.id = r.shop_id
  JOIN public.reception_links l ON l.shop_id = r.shop_id AND l.reception_id = r.id AND l.token_hash = link_hash
  JOIN public.vehicles v ON v.shop_id = r.shop_id AND v.id = r.vehicle_id
  LEFT JOIN public.vehicle_makes mk ON mk.id = v.make_id
  LEFT JOIN public.vehicle_models md ON md.make_id = v.make_id AND md.id = v.model_id
  WHERE r.shop_id = shop AND r.id = reception
  $$;
-- The receipt, a photo and «Acepto» by the link alone (F2-J3) went with F2-J4's contract: each needs a session now.
DROP FUNCTION IF EXISTS app.reception_receipt(text, text, text);
DROP FUNCTION IF EXISTS app.reception_receipt_photo(text, text, uuid, text);
DROP FUNCTION IF EXISTS app.reception_accept(text, text, text, text);
-- The receipt within this browser's session after its code (F2-J4, as app_guest): nothing without one; a miss counts a try.
CREATE OR REPLACE FUNCTION app.reception_receipt(link_hash text, ip text, file_key text, session_hash text)
  RETURNS TABLE (shop_name text, shop_phone text, number int, status public.reception_status, received_at timestamptz,
                 voided_at timestamptz, plate text, no_plate boolean, vehicle_type public.vehicle_type, make text, model text,
                 year smallint, color public.vehicle_color, reported text, odometer_km int,
                 odometer_unreadable boolean, fuel smallint, fuel_unreadable boolean, damage_drawing text, damages jsonb,
                 belongings jsonb, belongings_note text, photos_none_reason text, promised_at timestamptz,
                 accepted_via public.reception_acceptance, accepted_by text, accepted_at timestamptz, terms_version text,
                 terms_text text, expires_at timestamptz, corrected jsonb, photos jsonb, shop_whatsapp boolean,
                 estimate_set_at timestamptz, pending boolean, seen text)
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
  AS $$
DECLARE
  hit record;
BEGIN
  PERFORM app.link_try(ip, EXISTS (SELECT 1 FROM app.link_open(link_hash)));
  SELECT * INTO hit FROM app.link_session_live(link_hash, session_hash);
  IF hit.reception_id IS NULL THEN
    RETURN;
  END IF;
  PERFORM app.link_file_key(link_hash, file_key);
  RETURN QUERY SELECT * FROM app.link_receipt(hit.shop_id, hit.reception_id, link_hash);
END
$$;
-- A full photo's file within this browser's session (F2-J4, as app_guest); counted as the page is.
CREATE OR REPLACE FUNCTION app.reception_receipt_photo(link_hash text, ip text, photo uuid, file_key text, session_hash text)
  RETURNS text
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
  AS $$
DECLARE
  hit record;
  file text;
BEGIN
  SELECT * INTO hit FROM app.link_session_live(link_hash, session_hash);
  IF hit.reception_id IS NOT NULL THEN
    SELECT p.path INTO file FROM public.reception_photos p
    WHERE p.shop_id = hit.shop_id AND p.reception_id = hit.reception_id AND p.id = photo;
  END IF;
  PERFORM app.link_try(ip, file IS NOT NULL);
  IF file IS NOT NULL THEN
    PERFORM app.link_file_key(link_hash, file_key);
  END IF;
  RETURN file;
END
$$;
-- The customer's «Acepto» (F2-J3): once, of a received reception pending it and as its page showed it, with the name typed and the address its session's code went to (F2-J4).
DROP FUNCTION IF EXISTS app.link_accept(uuid, uuid, text, text, text);
CREATE OR REPLACE FUNCTION app.link_accept(shop uuid, reception uuid, name text, seen text, email text, notice text) RETURNS text
  LANGUAGE plpgsql SET search_path = ''
  AS $$
DECLARE
  r record;
  typed text := nullif(btrim(name, E' \t\r\n'), '');
BEGIN
  -- Two «Acepto» at once: the second waits for the first, and finds it accepted.
  PERFORM app.hold_reception(reception);
  SELECT x.status, x.accepted_via, x.accepted_at INTO r FROM public.receptions x
  WHERE x.shop_id = shop AND x.id = reception FOR UPDATE;
  IF r.status = 'voided' THEN
    RETURN 'anulada';
  END IF;
  IF r.accepted_via IS DISTINCT FROM 'link' OR r.accepted_at IS NOT NULL THEN
    RETURN 'ya';
  END IF;
  IF typed IS NULL OR char_length(typed) > 120 THEN
    RETURN 'nombre';
  END IF;
  IF app.receipt_seen(shop, reception) IS DISTINCT FROM seen THEN
    RETURN 'cambio';
  END IF;
  PERFORM set_config('app.accepting', 'on', true);
  UPDATE public.receptions x SET accepted_by = typed, accepted_email = email, notice_version = notice
  WHERE x.shop_id = shop AND x.id = reception;
  PERFORM set_config('app.accepting', '', true);
  RETURN 'aceptada';
END
$$;
-- «Acepto» within this browser's session (F2-J4, as app_guest): an ended one, or one whose code is not of the last 30 minutes (F2-J5), answers so, and the page asks for a new code; a miss counts a try. The privacy notice's version goes with it (R14, F2-K2).
DROP FUNCTION IF EXISTS app.reception_accept(text, text, text, text, text);
DROP FUNCTION IF EXISTS app.reception_accept(text, text, text, text, text, text);
CREATE FUNCTION app.reception_accept(link_hash text, ip text, session_hash text, name text, seen text, notice text) RETURNS text
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
  AS $$
DECLARE
  hit record;
  live record;
BEGIN
  SELECT * INTO hit FROM app.link_open(link_hash);
  PERFORM app.link_try(ip, FOUND);
  IF hit.link_id IS NULL THEN
    RETURN NULL;
  END IF;
  -- Held first (F2-K): a session that ends while this one waits accepts nothing.
  PERFORM app.hold_reception(hit.reception_id);
  SELECT * INTO live FROM app.link_session_live(link_hash, session_hash);
  IF live.reception_id IS NULL THEN
    RETURN 'sesion';
  END IF;
  IF NOT live.fresh THEN
    RETURN 'renovar';
  END IF;
  RETURN app.link_accept(live.shop_id, live.reception_id, name, seen, live.email, notice);
END
$$;
-- Storage's check for someone signed out (F2-J): a photo's file of the reception a live link opens, asked with a key of the last two minutes; Storage hands over the request's headers.
CREATE OR REPLACE FUNCTION app.link_file_allowed(file text) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.link_file_keys k
    CROSS JOIN LATERAL app.link_reception(k.link_hash) AS h
    JOIN public.reception_photos p ON p.shop_id = h.shop_id AND p.reception_id = h.reception_id
    WHERE k.key_hash = encode(sha256(convert_to(
            nullif(current_setting('request.headers', true), '')::jsonb ->> 'x-receipt-key', 'UTF8')), 'hex')
      AND k.expires_at > now() AND file IN (p.path, p.thumb_path))
  $$;
DO $$
BEGIN
  IF to_regclass('storage.objects') IS NOT NULL THEN
    DROP POLICY IF EXISTS reception_photos_link_read ON storage.objects;
    CREATE POLICY reception_photos_link_read ON storage.objects
      FOR SELECT TO anon
      USING (bucket_id = 'reception-photos' AND app.link_file_allowed(name));
  END IF;
END
$$;
-- The daily job keeps no try past the hour the limit counts, nor a key for Storage past its two minutes (one would say when a link was opened).
GRANT SELECT (id, created_at), DELETE ON public.link_tries TO app_job;
GRANT SELECT (key_hash, expires_at), DELETE ON public.link_file_keys TO app_job;
DROP POLICY IF EXISTS link_file_keys_expired_read ON public.link_file_keys;
CREATE POLICY link_file_keys_expired_read ON public.link_file_keys
  FOR SELECT TO app_job
  USING ((SELECT app.job_kind()) = 'link_try_retention' AND expires_at < now());
DROP POLICY IF EXISTS link_file_keys_expired_delete ON public.link_file_keys;
CREATE POLICY link_file_keys_expired_delete ON public.link_file_keys
  FOR DELETE TO app_job
  USING ((SELECT app.job_kind()) = 'link_try_retention' AND expires_at < now());
DROP POLICY IF EXISTS link_tries_expired_read ON public.link_tries;
CREATE POLICY link_tries_expired_read ON public.link_tries
  FOR SELECT TO app_job
  USING ((SELECT app.job_kind()) = 'link_try_retention' AND created_at < now() - interval '1 hour');
DROP POLICY IF EXISTS link_tries_expired_delete ON public.link_tries;
CREATE POLICY link_tries_expired_delete ON public.link_tries
  FOR DELETE TO app_job
  USING ((SELECT app.job_kind()) = 'link_try_retention' AND created_at < now() - interval '1 hour');
-- A link's codes and sessions (F2-J4): who receives sees when they were sent and began, never a hash; only the guest's functions write them.
GRANT SELECT (shop_id, id, link_id, created_at, expires_at, used_at) ON public.link_codes TO app_user;
GRANT SELECT (shop_id, id, link_id, created_at, expires_at, ended_at) ON public.link_sessions TO app_user;
DROP POLICY IF EXISTS link_codes_senders ON public.link_codes;
CREATE POLICY link_codes_senders ON public.link_codes
  FOR SELECT TO app_user
  USING (shop_id = (SELECT app.shop_id()) AND (SELECT app.actor_role()) IN ('owner', 'admin', 'reception'));
DROP POLICY IF EXISTS link_sessions_senders ON public.link_sessions;
CREATE POLICY link_sessions_senders ON public.link_sessions
  FOR SELECT TO app_user
  USING (shop_id = (SELECT app.shop_id()) AND (SELECT app.actor_role()) IN ('owner', 'admin', 'reception'));
-- The daily job keeps no code past the hour and Costa Rica's day its limits count, nor a session past its end.
GRANT SELECT (shop_id, id, created_at), DELETE ON public.link_codes TO app_job;
GRANT SELECT (shop_id, id, expires_at, ended_at), DELETE ON public.link_sessions TO app_job;
DROP POLICY IF EXISTS link_codes_expired_read ON public.link_codes;
CREATE POLICY link_codes_expired_read ON public.link_codes
  FOR SELECT TO app_job
  USING ((SELECT app.job_kind()) = 'link_try_retention'
         AND created_at < least(now() - interval '1 hour', date_trunc('day', now(), 'America/Costa_Rica')));
DROP POLICY IF EXISTS link_codes_expired_delete ON public.link_codes;
CREATE POLICY link_codes_expired_delete ON public.link_codes
  FOR DELETE TO app_job
  USING ((SELECT app.job_kind()) = 'link_try_retention'
         AND created_at < least(now() - interval '1 hour', date_trunc('day', now(), 'America/Costa_Rica')));
DROP POLICY IF EXISTS link_sessions_expired_read ON public.link_sessions;
CREATE POLICY link_sessions_expired_read ON public.link_sessions
  FOR SELECT TO app_job
  USING ((SELECT app.job_kind()) = 'link_try_retention' AND (expires_at < now() OR ended_at IS NOT NULL));
DROP POLICY IF EXISTS link_sessions_expired_delete ON public.link_sessions;
CREATE POLICY link_sessions_expired_delete ON public.link_sessions
  FOR DELETE TO app_job
  USING ((SELECT app.job_kind()) = 'link_try_retention' AND (expires_at < now() OR ended_at IS NOT NULL));

-- 19. Live updates (docs/realtime.md): a change sends its kind and id on a private topic, never its data; Realtime asks app.live_allowed who hears it.

-- Whether the JWT's person may hear a topic (and, for presence, be seen on it): theirs, or their shop's by their role now.
CREATE OR REPLACE FUNCTION app.live_allowed(topic text, extension text) RETURNS boolean
  LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
  AS $$
DECLARE
  id_re constant text := '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
  sub text := coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''),
                       nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub');
  parts text[];
  acting public.role;
BEGIN
  IF sub IS NULL OR sub !~ ('^' || id_re || '$') OR topic IS NULL THEN
    RETURN false;
  END IF;
  IF topic ~ ('^person:' || id_re || '$') THEN
    RETURN extension = 'broadcast' AND substr(topic, 8) = sub;
  END IF;
  parts := regexp_match(topic, '^shop:(' || id_re || '):(receptions|customers|team|reception:(' || id_re || '))$');
  IF parts IS NULL THEN
    RETURN false;
  END IF;
  SELECT m.role INTO acting FROM public.memberships m
  WHERE m.shop_id = parts[1]::uuid AND m.profile_id = sub::uuid;
  IF acting IS NULL THEN
    RETURN false;
  ELSIF parts[2] = 'customers' THEN
    RETURN extension = 'broadcast';
  ELSIF parts[2] = 'team' THEN
    RETURN extension = 'broadcast' AND acting IN ('owner', 'admin');
  ELSIF acting NOT IN ('owner', 'admin', 'reception') THEN
    RETURN false;
  ELSIF parts[2] = 'receptions' THEN
    RETURN extension = 'broadcast';
  END IF;
  -- A draft of that shop: where its people are seen and its steps change.
  RETURN EXISTS (SELECT 1 FROM public.receptions r
                 WHERE r.shop_id = parts[1]::uuid AND r.id = parts[3]::uuid AND r.status = 'draft');
END
$$;

-- One signal, from the change's own transaction: Realtime sends it once committed, and an undone change sends none.
CREATE OR REPLACE FUNCTION app.live_send(topic text, kind text, id uuid) RETURNS void
  LANGUAGE plpgsql SET search_path = ''
  AS $$
BEGIN
  -- A database without Realtime (CI's plain Postgres before its stub) sends nothing.
  IF id IS NOT NULL AND to_regprocedure('realtime.send(jsonb, text, text, boolean)') IS NOT NULL THEN
    PERFORM realtime.send(jsonb_build_object('kind', kind, 'id', id), 'changed', topic, true);
  END IF;
END
$$;

-- What changed, by table: the topics that show it, a kind and an id each.
CREATE OR REPLACE FUNCTION app.live_signal() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
  AS $$
DECLARE
  shop text;
  people text;
BEGIN
  -- Ajustes and «Mi perfil» open elsewhere (F2-K2): who edits the shop, and the person's own tabs.
  IF TG_TABLE_NAME = 'shops' THEN
    PERFORM app.live_send('shop:' || NEW.id || ':team', 'shop', NEW.id);
    RETURN NULL;
  ELSIF TG_TABLE_NAME = 'profiles' THEN
    PERFORM app.live_send('person:' || NEW.id, 'profile', NEW.id);
    RETURN NULL;
  END IF;
  shop := CASE WHEN TG_OP = 'DELETE' THEN OLD.shop_id ELSE NEW.shop_id END;
  people := 'shop:' || shop || ':customers';
  IF TG_TABLE_NAME = 'customers' THEN
    PERFORM app.live_send(people, 'customer', CASE WHEN TG_OP = 'DELETE' THEN OLD.id ELSE NEW.id END);
  ELSIF TG_TABLE_NAME = 'vehicles' THEN
    PERFORM app.live_send(people, 'vehicle', CASE WHEN TG_OP = 'DELETE' THEN OLD.id ELSE NEW.id END);
    IF TG_OP <> 'DELETE' THEN
      PERFORM app.live_send(people, 'customer', NEW.customer_id);
    END IF;
    IF TG_OP = 'DELETE' OR (TG_OP = 'UPDATE' AND OLD.customer_id IS DISTINCT FROM NEW.customer_id) THEN
      PERFORM app.live_send(people, 'customer', OLD.customer_id);
    END IF;
  ELSIF TG_TABLE_NAME = 'receptions' THEN
    DECLARE
      r record;
    BEGIN
      IF TG_OP = 'DELETE' THEN r := OLD; ELSE r := NEW; END IF;
      PERFORM app.live_send('shop:' || shop || ':receptions', 'reception', r.id);
      PERFORM app.live_send('shop:' || shop || ':reception:' || r.id, 'reception', r.id);
      -- A draft started, gone or received: «En curso»'s count on «Recibir» (F2-F5).
      IF TG_OP <> 'UPDATE' OR OLD.status IS DISTINCT FROM NEW.status THEN
        PERFORM app.live_send('shop:' || shop || ':receptions', 'draft', r.id);
      END IF;
      -- Started, gone, received, corrected or voided: the screens that show its customer or its vehicle.
      IF TG_OP <> 'UPDATE' OR OLD.status IS DISTINCT FROM NEW.status OR OLD.status <> 'draft' THEN
        PERFORM app.live_send(people, 'customer', r.customer_id);
        PERFORM app.live_send(people, 'vehicle', r.vehicle_id);
      END IF;
      -- A received one corrected or voided (F2-H2): its page, which every member reads, hears it on the customers' topic.
      IF TG_OP = 'UPDATE' AND OLD.status <> 'draft' THEN
        PERFORM app.live_send(people, 'reception', r.id);
      END IF;
    END;
  ELSIF TG_TABLE_NAME = 'reception_photos' THEN
    DECLARE
      p record;
    BEGIN
      IF TG_OP = 'DELETE' THEN p := OLD; ELSE p := NEW; END IF;
      PERFORM app.live_send('shop:' || shop || ':reception:' || p.reception_id, 'reception', p.reception_id);
      PERFORM app.live_send(people, 'reception', p.reception_id);
    END;
  ELSIF TG_TABLE_NAME = 'reception_links' THEN
    -- Made, revoked (F2-K) or locked by wrong codes (F2-J5): its reception's page shows it.
    PERFORM app.live_send(people, 'reception', NEW.reception_id);
  ELSIF TG_TABLE_NAME = 'work_orders' THEN
    -- Moved (docs/f3.md): its reception's pages and its own, and the ones of its vehicle and customer.
    DECLARE
      r record;
    BEGIN
      SELECT x.id, x.vehicle_id, x.customer_id INTO r FROM public.receptions x WHERE x.shop_id = NEW.shop_id AND x.id = NEW.reception_id;
      PERFORM app.live_send(people, 'reception', r.id);
      PERFORM app.live_send(people, 'vehicle', r.vehicle_id);
      PERFORM app.live_send(people, 'customer', r.customer_id);
    END;
  ELSIF TG_TABLE_NAME = 'customer_retention' THEN
    -- Noticed, kept or no longer due (R15, F2-K2): the owner's list in Inicio.
    PERFORM app.live_send(people, 'customer', CASE WHEN TG_OP = 'DELETE' THEN OLD.customer_id ELSE NEW.customer_id END);
  ELSIF TG_TABLE_NAME = 'memberships' THEN
    DECLARE
      m record;
    BEGIN
      IF TG_OP = 'DELETE' THEN m := OLD; ELSE m := NEW; END IF;
      PERFORM app.live_send('shop:' || shop || ':team', 'member', m.profile_id);
      PERFORM app.live_send('person:' || m.profile_id, 'access', m.shop_id);
    END;
  ELSIF TG_TABLE_NAME = 'invitations' THEN
    PERFORM app.live_send('shop:' || shop || ':team', 'invitation', CASE WHEN TG_OP = 'DELETE' THEN OLD.id ELSE NEW.id END);
  ELSIF TG_TABLE_NAME = 'invitation_emails' THEN
    PERFORM app.live_send('shop:' || shop || ':team', 'invitation',
                          CASE WHEN TG_OP = 'DELETE' THEN OLD.invitation_id ELSE NEW.invitation_id END);
  END IF;
  RETURN NULL;
END
$$;
CREATE OR REPLACE TRIGGER live_signal AFTER INSERT OR UPDATE OR DELETE ON public.customers
  FOR EACH ROW EXECUTE FUNCTION app.live_signal();
CREATE OR REPLACE TRIGGER live_signal AFTER INSERT OR UPDATE OR DELETE ON public.vehicles
  FOR EACH ROW EXECUTE FUNCTION app.live_signal();
CREATE OR REPLACE TRIGGER live_signal AFTER INSERT OR UPDATE OR DELETE ON public.receptions
  FOR EACH ROW EXECUTE FUNCTION app.live_signal();
CREATE OR REPLACE TRIGGER live_signal AFTER INSERT OR DELETE ON public.reception_photos
  FOR EACH ROW EXECUTE FUNCTION app.live_signal();
CREATE OR REPLACE TRIGGER live_signal AFTER UPDATE ON public.reception_links
  FOR EACH ROW WHEN ((OLD.locked_at, OLD.revoked_at) IS DISTINCT FROM (NEW.locked_at, NEW.revoked_at)) EXECUTE FUNCTION app.live_signal();
CREATE OR REPLACE TRIGGER live_signal_made AFTER INSERT ON public.reception_links
  FOR EACH ROW EXECUTE FUNCTION app.live_signal();
CREATE OR REPLACE TRIGGER live_signal AFTER INSERT OR UPDATE OR DELETE ON public.customer_retention
  FOR EACH ROW EXECUTE FUNCTION app.live_signal();
CREATE OR REPLACE TRIGGER live_signal AFTER UPDATE ON public.shops
  FOR EACH ROW WHEN (OLD.revision <> NEW.revision) EXECUTE FUNCTION app.live_signal();
CREATE OR REPLACE TRIGGER live_signal AFTER UPDATE ON public.profiles
  FOR EACH ROW WHEN (OLD.revision <> NEW.revision) EXECUTE FUNCTION app.live_signal();
CREATE OR REPLACE TRIGGER live_signal AFTER INSERT OR UPDATE OR DELETE ON public.memberships
  FOR EACH ROW EXECUTE FUNCTION app.live_signal();
CREATE OR REPLACE TRIGGER live_signal AFTER INSERT OR UPDATE OR DELETE ON public.invitations
  FOR EACH ROW EXECUTE FUNCTION app.live_signal();
CREATE OR REPLACE TRIGGER live_signal AFTER INSERT OR UPDATE OR DELETE ON public.invitation_emails
  FOR EACH ROW EXECUTE FUNCTION app.live_signal();

-- Who hears a topic, and who is seen on a reception's: Realtime's check at each join and new token, as the JWT's role.
DO $$
BEGIN
  IF to_regclass('realtime.messages') IS NOT NULL THEN
    DROP POLICY IF EXISTS live_hear ON realtime.messages;
    CREATE POLICY live_hear ON realtime.messages
      FOR SELECT TO authenticated
      USING ((realtime.messages.extension = 'broadcast' AND (SELECT app.live_allowed((SELECT realtime.topic()), 'broadcast')))
             OR (realtime.messages.extension = 'presence' AND (SELECT app.live_allowed((SELECT realtime.topic()), 'presence'))));
    -- Browsers never broadcast: they only say they are on a reception.
    DROP POLICY IF EXISTS live_track ON realtime.messages;
    CREATE POLICY live_track ON realtime.messages
      FOR INSERT TO authenticated
      WITH CHECK (realtime.messages.extension = 'presence' AND (SELECT app.live_allowed((SELECT realtime.topic()), 'presence')));
  END IF;
END
$$;

-- 20. The catalog's decisions (as app_operator, docs/f2.md, "The catalog"): each function answers the admin alone, and none says a shop, a person or a date.
ALTER TABLE public.vehicle_catalog_decisions FORCE ROW LEVEL SECURITY;
GRANT SELECT ON public.vehicle_catalog_decisions TO app_operator;
DROP POLICY IF EXISTS vehicle_catalog_decisions_admin_read ON public.vehicle_catalog_decisions;
CREATE POLICY vehicle_catalog_decisions_admin_read ON public.vehicle_catalog_decisions
  FOR SELECT TO app_operator
  USING ((SELECT app.is_admin()));
-- A text as the app compares names (src/lib/vehicle-form.ts, fold); one with no letter it knows, as it is.
CREATE OR REPLACE FUNCTION app.catalog_key(input text) RETURNS text
  LANGUAGE sql IMMUTABLE SET search_path = ''
  AS $$ SELECT coalesce(replace(app.search_key(input), ' ', ''), lower(btrim(input)), '') $$;
-- A name as the dataset takes it: one space between words, 1 to 60, a letter or a digit in it; null when it is not.
CREATE OR REPLACE FUNCTION app.catalog_name(input text) RETURNS text
  LANGUAGE sql IMMUTABLE SET search_path = ''
  AS $$ SELECT CASE WHEN app.search_key(n) IS NOT NULL AND length(n) <= 60 THEN n END
        FROM btrim(regexp_replace(input, '\s+', ' ', 'g')) n $$;
-- The last answer the catalog's dataset holds, by its order; none in a database that never gave it.
CREATE OR REPLACE FUNCTION app.catalog_published() RETURNS int
  LANGUAGE sql STABLE SET search_path = ''
  AS $$ SELECT coalesce(max(d.seq), 0) FROM public.vehicle_catalog_state s
        JOIN public.vehicle_catalog_decisions d ON d.id = s.decided $$;
-- Whether the catalog offers a model, or any of a make's: one out of it may stay for the vehicle that has it (tools/db/catalog-loader.mjs).
CREATE OR REPLACE FUNCTION app.catalog_has(model text, make text) RETURNS boolean
  LANGUAGE sql STABLE SET search_path = ''
  AS $$ SELECT EXISTS (SELECT 1 FROM public.vehicle_model_types t WHERE t.model_id = model)
          OR EXISTS (SELECT 1 FROM public.vehicle_models o JOIN public.vehicle_model_types t ON t.model_id = o.id
                     WHERE o.make_id = make) $$;
-- The last answer of each group typed and of each name, whether it waits for a deploy, and the model it is over as the catalog has it since: itself, or the one it joined.
CREATE OR REPLACE FUNCTION app.catalog_answers()
  RETURNS TABLE (entry uuid, seq int, answer public.catalog_answer, type public.vehicle_type, was text, make_id text,
                 make_name text, model_id text, model_name text, offered boolean, pending boolean, now_id text)
  LANGUAGE sql STABLE SET search_path = ''
  AS $$
  WITH state AS MATERIALIZED (
    SELECT app.catalog_published() AS published, s.merges FROM public.vehicle_catalog_state s
  )
  SELECT DISTINCT ON (x.entry, CASE WHEN x.entry IS NULL THEN x.model_id END)
         x.entry, x.seq, x.answer, x.type, x.was, x.make_id, x.make_name, x.model_id, x.model_name, x.offered,
         x.seq > s.published, coalesce(s.merges ->> x.model_id, x.model_id)
  FROM public.vehicle_catalog_decisions x CROSS JOIN state s
  WHERE app.is_admin()
  ORDER BY x.entry, CASE WHEN x.entry IS NULL THEN x.model_id END, x.seq DESC $$;
-- The same by model: the last answer over its name, the last group that chose it or added it, and whether it is on its way out, which a later choice stops.
CREATE OR REPLACE FUNCTION app.catalog_named()
  RETURNS TABLE (model_id text, seq int, chosen int, added int, leaves boolean)
  LANGUAGE sql STABLE SET search_path = ''
  AS $$
  SELECT s.model_id, max(s.seq) FILTER (WHERE s.entry IS NULL), max(s.seq) FILTER (WHERE s.entry IS NOT NULL),
         max(s.seq) FILTER (WHERE s.answer = 'added'),
         coalesce(max(s.seq) FILTER (WHERE s.answer = 'removed' AND s.pending)
                  > coalesce(max(s.seq) FILTER (WHERE s.entry IS NOT NULL), 0), false)
  FROM app.catalog_answers() s WHERE s.model_id IS NOT NULL GROUP BY s.model_id $$;
-- What the shops typed, by type and text, with how often, and what was decided of it: an answer whose name left the catalog since is none. A deploy publishes one that changes the catalog or that vehicles take their name from (tools/db/catalog-loader.mjs), one answered before included when its type gets the name now.
DROP FUNCTION IF EXISTS app.catalog_entries();
CREATE OR REPLACE FUNCTION app.catalog_entries()
  RETURNS TABLE (entry uuid, type public.vehicle_type, make_id text, make text, make_other text, model_other text,
                 seen int, seq int, answer public.catalog_answer, to_make_id text, to_make text, to_model_id text,
                 to_model text, offered boolean, waits boolean, applied boolean, moved boolean)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  AS $$
  WITH typed AS (
    SELECT md5(concat_ws('|', coalesce(m.type::text, ''), coalesce(m.make_id, ''), app.catalog_key(m.make_other),
                         app.catalog_key(m.model_other)))::uuid AS entry,
           m.type, m.make_id, m.make_other, m.model_other, m.seen, m.id
    FROM public.vehicle_catalog_misses m
    WHERE app.is_admin()
  ), g AS (
    -- Shown as it was typed the most.
    SELECT t.entry, t.type, t.make_id, (array_agg(t.make_other ORDER BY t.seen DESC, t.id))[1] AS make_other,
           (array_agg(t.model_other ORDER BY t.seen DESC, t.id))[1] AS model_other, sum(t.seen)::int AS seen
    FROM typed t GROUP BY t.entry, t.type, t.make_id
  ), said AS MATERIALIZED (
    SELECT * FROM app.catalog_answers()
  ), named AS MATERIALIZED (
    SELECT * FROM app.catalog_named()
  ), new_makes AS MATERIALIZED (
    -- A name several add is written as the last of them did, its make too.
    SELECT DISTINCT ON (s.make_id) s.make_id, s.make_name FROM said s
    WHERE s.answer = 'added' AND s.pending ORDER BY s.make_id, s.seq DESC
  ), new_models AS MATERIALIZED (
    SELECT DISTINCT ON (s.model_id) s.model_id, s.model_name FROM said s
    WHERE s.answer = 'added' AND s.pending ORDER BY s.model_id, s.seq DESC
  ), decided AS MATERIALIZED (
    SELECT s.entry, s.type, s.answer, s.pending, s.offered, (s.answer = 'added' OR s.offered) AS changes,
           coalesce(h.make_id, s.make_id) AS make_id, coalesce(k.name, nk.make_name, s.make_name) AS make_name,
           CASE WHEN h.id IS NULL THEN s.model_id ELSE h.id END AS model_id,
           coalesce(h.name, nm.model_name, s.model_name) AS model_name,
           -- Whether its type has the name, as a vehicle's must.
           CASE WHEN s.model_id IS NULL AND s.type IS NULL THEN app.catalog_has(NULL, s.make_id)
                WHEN s.model_id IS NULL
                THEN (s.make_id, s.type) IN (SELECT o.make_id, t.type FROM public.vehicle_models o
                                             JOIN public.vehicle_model_types t ON t.model_id = o.id)
                WHEN s.type IS NULL THEN h.id IS NOT NULL
                ELSE (s.now_id, s.type) IN (SELECT t.model_id, t.type FROM public.vehicle_model_types t) END AS there
    FROM said s
    LEFT JOIN named n ON n.model_id = s.now_id
    LEFT JOIN public.vehicle_models h ON h.id = s.now_id
      AND EXISTS (SELECT 1 FROM public.vehicle_model_types t WHERE t.model_id = h.id)
    LEFT JOIN public.vehicle_makes k ON k.id = coalesce(h.make_id, s.make_id)
    LEFT JOIN new_makes nk ON nk.make_id = s.make_id
    LEFT JOIN new_models nm ON nm.model_id = s.model_id
    WHERE s.entry IS NOT NULL AND s.answer <> 'undone' AND NOT coalesce(n.leaves, false)
      AND CASE WHEN s.answer = 'set_aside' THEN true
               WHEN s.model_id IS NULL THEN app.catalog_has(NULL, s.make_id)
               WHEN s.answer = 'added' AND s.pending THEN true
               WHEN (s.answer = 'added' OR s.offered) AND NOT s.pending
                 THEN EXISTS (SELECT 1 FROM public.vehicle_model_types t WHERE t.model_id = s.now_id AND t.type = s.type)
               ELSE h.id IS NOT NULL END
  ), coming AS MATERIALIZED (
    -- The names the next deploy offers, each for its type.
    SELECT DISTINCT d.make_id, d.model_id, d.type FROM decided d WHERE d.pending AND d.changes
  )
  SELECT g.entry, g.type, g.make_id, k.name, g.make_other, g.model_other, g.seen,
         -- An answer over the name changes what is shown here too.
         greatest(s.seq, n.seq), d.answer, d.make_id, d.make_name, d.model_id, d.model_name,
         coalesce(d.offered, false),
         coalesce(d.pending AND (d.changes OR d.there) OR NOT d.there AND (
           (d.model_id, d.type) IN (SELECT o.model_id, o.type FROM coming o)
           OR d.model_id IS NULL AND (d.make_id, d.type) IN (SELECT o.make_id, o.type FROM coming o)), false),
         coalesce(d.changes AND d.there AND NOT d.pending, false), coalesce(d.there AND NOT d.pending, false)
  FROM g
  LEFT JOIN public.vehicle_makes k ON k.id = g.make_id
  LEFT JOIN said s ON s.entry = g.entry
  LEFT JOIN named n ON n.model_id = s.now_id
  LEFT JOIN decided d ON d.entry = g.entry $$;
-- The names no second source confirms, and any other one answered here: whether their make has one confirmed, whether a vehicle uses them, the answer, and what waits for a deploy. Every one, or the one asked for.
CREATE OR REPLACE FUNCTION app.catalog_names(for_model text DEFAULT NULL)
  RETURNS TABLE (id text, make_id text, make text, name text, known boolean, used boolean, seq int,
                 answer public.catalog_answer, new_name text, waits boolean)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  AS $$
  WITH published AS MATERIALIZED (
    SELECT c.* FROM public.vehicle_catalog_decisions c
    WHERE c.entry IS NULL AND c.answer = 'corrected' AND c.seq <= (SELECT app.catalog_published())
      AND (for_model IS NULL OR c.model_id = for_model)
  ), named AS MATERIALIZED (
    SELECT n.*, s.answer, s.was, s.model_name, coalesce(s.pending AND s.seq > coalesce(n.added, 0), false) AS pending
    FROM app.catalog_named() n
    LEFT JOIN app.catalog_answers() s ON s.entry IS NULL AND s.model_id = n.model_id
    WHERE for_model IS NULL OR n.model_id = for_model
  ), rows AS (
    SELECT m.id, m.make_id, k.name AS make, m.name, m.unconfirmed, greatest(n.seq, n.chosen) AS seq,
           EXISTS (SELECT 1 FROM public.vehicles v WHERE v.make_id = m.make_id AND v.model_id = m.id) AS used,
           CASE WHEN n.leaves THEN 'removed' WHEN n.added > coalesce(n.seq, 0) THEN 'right'
                WHEN n.answer IN ('right', 'corrected') THEN n.answer END::public.catalog_answer AS answer,
           -- The name it goes to: the one written, or the one it had before a correction published and taken back since.
           CASE WHEN n.leaves OR NOT n.pending THEN NULL WHEN n.answer = 'corrected' THEN n.model_name
                WHEN EXISTS (SELECT 1 FROM published c WHERE c.model_id = m.id AND c.model_name = m.name)
                  THEN n.was END AS wanted
    FROM public.vehicle_models m
    JOIN public.vehicle_makes k ON k.id = m.make_id
    LEFT JOIN named n ON n.model_id = m.id
    WHERE app.is_admin() AND (for_model IS NULL OR m.id = for_model)
      AND EXISTS (SELECT 1 FROM public.vehicle_model_types t WHERE t.model_id = m.id)
  )
  SELECT r.id, r.make_id, r.make, r.name,
         EXISTS (SELECT 1 FROM public.vehicle_models o JOIN public.vehicle_model_types t ON t.model_id = o.id
                 WHERE o.make_id = r.make_id AND NOT o.unconfirmed),
         r.used, r.seq, CASE WHEN r.wanted <> r.name THEN 'corrected' ELSE r.answer END::public.catalog_answer,
         CASE WHEN r.wanted <> r.name THEN r.wanted END,
         coalesce(r.answer = 'removed' OR r.wanted <> r.name, false)
  FROM rows r
  WHERE r.unconfirmed OR r.answer IS NOT NULL OR r.wanted <> r.name
    OR EXISTS (SELECT 1 FROM public.vehicle_catalog_decisions d WHERE d.model_id = r.id AND d.answer = 'added') $$;
-- The catalog's makes, for a model that lacks one.
CREATE OR REPLACE FUNCTION app.catalog_makes() RETURNS TABLE (id text, name text)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  AS $$ SELECT k.id, k.name FROM public.vehicle_makes k
        WHERE app.is_admin() AND EXISTS (SELECT 1 FROM public.vehicle_models o JOIN public.vehicle_model_types t
                                         ON t.model_id = o.id WHERE o.make_id = k.id) $$;
-- The catalog's makes and models closest to a text, whether the type offers each, and the types that do.
DROP FUNCTION IF EXISTS app.catalog_matches(text, public.vehicle_type);
CREATE OR REPLACE FUNCTION app.catalog_matches(query text, for_type public.vehicle_type)
  RETURNS TABLE (make_id text, make text, model_id text, model text, offered boolean, types public.vehicle_type[])
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  AS $$
  SELECT n.make_id, n.make, n.model_id, n.model,
         EXISTS (SELECT 1 FROM public.vehicle_model_types t JOIN public.vehicle_models o ON o.id = t.model_id
                 WHERE t.type = for_type AND o.make_id = n.make_id AND o.id = coalesce(n.model_id, o.id)),
         ARRAY(SELECT DISTINCT t.type FROM public.vehicle_model_types t JOIN public.vehicle_models o ON o.id = t.model_id
               WHERE o.make_id = n.make_id AND o.id = coalesce(n.model_id, o.id) ORDER BY t.type)
  FROM (SELECT k.id AS make_id, k.name AS make, o.id AS model_id, o.name AS model,
               app.search_key(concat_ws(' ', k.name, o.name)) AS key
        FROM public.vehicle_makes k JOIN public.vehicle_models o ON o.make_id = k.id
        WHERE EXISTS (SELECT 1 FROM public.vehicle_model_types t WHERE t.model_id = o.id)
        UNION ALL
        SELECT k.id, k.name, NULL, NULL, app.search_key(k.name) FROM app.catalog_makes() k) n
  CROSS JOIN (SELECT app.search_key(query) AS key) q
  CROSS JOIN LATERAL (SELECT greatest(extensions.similarity(n.key, q.key),
                                      extensions.word_similarity(q.key, n.key) * 0.9) AS score) s
  WHERE app.is_admin() AND s.score >= 0.3
  ORDER BY s.score DESC, n.make, n.model NULLS FIRST
  LIMIT 8 $$;
-- What the catalog's build takes (tools/catalog/decisions.mjs): what the screens say waits, over the last answer published; names of vehicles alone. One that only moves vehicles changes no name, so it is in no list. Null when nothing waits.
CREATE OR REPLACE FUNCTION app.catalog_decided() RETURNS jsonb
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
  AS $$
  WITH e AS MATERIALIZED (
    SELECT x.*, app.catalog_has(x.to_model_id, NULL) AS there,
           (x.type IS NULL OR EXISTS (SELECT 1 FROM public.vehicle_model_types t WHERE t.model_id = x.to_model_id AND t.type = x.type)) AS offers
    FROM app.catalog_entries() x WHERE x.waits
  ), n AS MATERIALIZED (
    SELECT * FROM app.catalog_names() x WHERE x.waits
  ), k AS MATERIALIZED (
    SELECT m.id, app.catalog_key(m.name) AS key FROM public.vehicle_makes m
  )
  SELECT jsonb_build_object(
    'after', (SELECT s.decided FROM public.vehicle_catalog_state s),
    'upto', (SELECT d.id FROM public.vehicle_catalog_decisions d ORDER BY d.seq DESC LIMIT 1),
    -- A new make the dataset gained by hand since is that one, whatever its id.
    'add', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', e.to_model_id, 'type', e.type,
              'makeId', coalesce((SELECT k.id FROM k WHERE k.id = e.to_make_id),
                                 (SELECT k.id FROM k WHERE k.key = app.catalog_key(e.to_make) LIMIT 1), e.to_make_id),
              'make', e.to_make, 'model', e.to_model) ORDER BY e.seq), '[]')
            FROM e WHERE e.answer = 'added' AND NOT e.there),
    'offer', (SELECT coalesce(jsonb_agg(jsonb_build_object('model', e.to_model_id, 'type', e.type) ORDER BY e.seq), '[]')
              FROM e WHERE e.there AND NOT e.offers AND (e.offered OR e.answer = 'added')),
    'rename', (SELECT coalesce(jsonb_object_agg(n.id, n.new_name), '{}') FROM n WHERE n.answer = 'corrected'),
    'remove', (SELECT coalesce(jsonb_agg(n.id ORDER BY n.id), '[]') FROM n WHERE n.answer = 'removed'))
  WHERE EXISTS (SELECT 1 FROM e) OR EXISTS (SELECT 1 FROM n) $$;
-- One answer over a group typed: `shown` is the decision its page showed, so one a second tab or a deploy changed is refused.
CREATE OR REPLACE FUNCTION app.catalog_entry_decide(for_entry uuid, shown int, decision public.catalog_answer,
    to_make text, to_model text, new_make text, new_model text, offer boolean) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
  AS $$
DECLARE
  g record;
  named text := app.catalog_name(new_model);
  brand text := app.catalog_name(new_make);
  in_make text := to_make;
  in_make_name text;
  is_model text;
  -- An added name's from its first answer, for every type and spelling.
  new_id text;
  stem text;
BEGIN
  IF NOT app.is_admin() THEN RAISE EXCEPTION 'role_not_allowed' USING ERRCODE = 'MB003'; END IF;
  -- One answer at a time: each is over what the ones before it left, and their order is the file's.
  PERFORM pg_advisory_xact_lock(hashtext('catalog'));
  SELECT * INTO g FROM app.catalog_entries() e WHERE e.entry = for_entry;
  IF NOT FOUND OR coalesce(g.seq, 0) IS DISTINCT FROM shown OR g.applied OR (decision = 'undone' AND g.answer IS NULL) THEN
    RAISE EXCEPTION 'catalog_changed' USING ERRCODE = 'MB052';
  END IF;
  IF (CASE decision
       WHEN 'added' THEN g.type IS NULL OR num_nonnulls(to_make, to_model) > 0
       WHEN 'matched' THEN num_nonnulls(to_make, to_model) <> 1 OR (to_make IS NOT NULL AND g.model_other IS NOT NULL)
       WHEN 'set_aside' THEN false
       WHEN 'undone' THEN false
       ELSE true END) THEN
    RAISE EXCEPTION 'catalog_decision' USING ERRCODE = 'MB055';
  END IF;
  IF decision = 'matched' THEN
    -- A name the page still showed, gone from the catalog since.
    IF NOT app.catalog_has(to_model, to_make) THEN RAISE EXCEPTION 'catalog_changed' USING ERRCODE = 'MB052'; END IF;
    SELECT o.name, o.make_id INTO is_model, in_make FROM public.vehicle_models o WHERE o.id = to_model;
    in_make := coalesce(in_make, to_make);
    SELECT k.name INTO in_make_name FROM public.vehicle_makes k WHERE k.id = in_make;
  ELSIF decision = 'added' THEN
    IF brand IS NULL THEN RAISE EXCEPTION 'catalog_make' USING ERRCODE = 'MB056'; END IF;
    IF named IS NULL THEN RAISE EXCEPTION 'catalog_decision' USING ERRCODE = 'MB055'; END IF;
    -- A make there is, whatever its spelling, or a new one whose id every spelling gives.
    SELECT k.id, k.name INTO in_make, in_make_name FROM public.vehicle_makes k
    WHERE app.catalog_key(k.name) = app.catalog_key(brand) OR k.id = left(app.catalog_key(brand), 60)
    ORDER BY app.catalog_key(k.name) = app.catalog_key(brand) DESC LIMIT 1;
    in_make := coalesce(in_make, left(app.catalog_key(brand), 60));
    -- What is there already is matched, and offered for the type if it was not.
    IF EXISTS (SELECT 1 FROM public.vehicle_models o WHERE o.make_id = in_make AND app.catalog_has(o.id, NULL)
               AND app.catalog_key(o.name) = app.catalog_key(named)) THEN
      RAISE EXCEPTION 'catalog_exists' USING ERRCODE = 'MB054';
    END IF;
    SELECT a.model_id INTO new_id FROM app.catalog_answers() a
    WHERE a.answer = 'added' AND a.pending AND a.make_id = in_make
      AND app.catalog_key(a.model_name) = app.catalog_key(named) LIMIT 1;
    IF new_id IS NULL THEN
      stem := rtrim(left(in_make || '-' || app.catalog_key(named), 110), '-') || '-added';
      -- Never one the catalog has under another name, or had and joined to another.
      SELECT i.id INTO new_id
      FROM (SELECT n, stem || CASE WHEN n > 1 THEN '-' || n ELSE '' END AS id FROM generate_series(1, 1000) n) i
      WHERE NOT app.catalog_has(i.id, NULL)
        AND NOT EXISTS (SELECT 1 FROM public.vehicle_catalog_state s WHERE s.merges ? i.id)
        AND NOT EXISTS (SELECT 1 FROM app.catalog_answers() a WHERE a.answer = 'added' AND a.pending AND a.model_id = i.id)
      ORDER BY i.n LIMIT 1;
    END IF;
  ELSE
    in_make := NULL;
  END IF;
  INSERT INTO public.vehicle_catalog_decisions
    (actor_id, answer, entry, type, was, make_id, make_name, model_id, model_name, offered)
  VALUES (app.profile_id(), decision, for_entry, g.type,
          concat_ws(' ', coalesce(g.make, g.make_other), g.model_other), in_make,
          CASE WHEN in_make IS NOT NULL THEN coalesce(in_make_name, brand) END, coalesce(new_id, to_model),
          CASE decision WHEN 'added' THEN named WHEN 'matched' THEN is_model END,
          decision = 'matched' AND offer AND to_model IS NOT NULL AND g.type IS NOT NULL AND NOT EXISTS (
            SELECT 1 FROM public.vehicle_model_types t WHERE t.model_id = to_model AND t.type = g.type));
END
$$;
-- One answer over a name: one a vehicle uses is never removed.
CREATE OR REPLACE FUNCTION app.catalog_name_decide(for_model text, shown int, decision public.catalog_answer, new_name text)
  RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
  AS $$
DECLARE
  n record;
  named text := app.catalog_name(new_name);
BEGIN
  IF NOT app.is_admin() THEN RAISE EXCEPTION 'role_not_allowed' USING ERRCODE = 'MB003'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('catalog'));
  SELECT * INTO n FROM app.catalog_names(for_model);
  -- A correction a deploy put in the catalog is corrected again, not undone.
  IF NOT FOUND OR coalesce(n.seq, 0) IS DISTINCT FROM shown
     OR (decision = 'undone' AND (n.answer IS NULL OR (n.answer = 'corrected' AND NOT n.waits))) THEN
    RAISE EXCEPTION 'catalog_changed' USING ERRCODE = 'MB052';
  END IF;
  IF (CASE decision
       WHEN 'right' THEN false
       WHEN 'corrected' THEN named IS NULL OR named = n.name
       WHEN 'removed' THEN false
       WHEN 'undone' THEN false
       ELSE true END) THEN
    RAISE EXCEPTION 'catalog_decision' USING ERRCODE = 'MB055';
  END IF;
  IF decision = 'removed' AND n.used THEN RAISE EXCEPTION 'catalog_in_use' USING ERRCODE = 'MB053'; END IF;
  INSERT INTO public.vehicle_catalog_decisions (actor_id, answer, was, make_id, make_name, model_id, model_name)
  VALUES (app.profile_id(), decision, n.name, n.make_id, n.make, n.id, CASE WHEN decision = 'corrected' THEN named END);
END
$$;

-- Owned by app_onboarding: handed over here, with CREATE on schema app for that moment only.
GRANT CREATE ON SCHEMA app TO app_onboarding;
ALTER FUNCTION app.invitation_offer(text) OWNER TO app_onboarding;
ALTER FUNCTION app.accept_invitation(text, text) OWNER TO app_onboarding;
ALTER FUNCTION app.create_shop(text, text, text, text) OWNER TO app_onboarding;
ALTER FUNCTION app.shop_invitation_offer(text) OWNER TO app_onboarding;
ALTER FUNCTION app.pending_invitations() OWNER TO app_onboarding;
ALTER FUNCTION app.accept_email_invitation(uuid) OWNER TO app_onboarding;
ALTER FUNCTION app.create_profile(text, text, public.role_form) OWNER TO app_onboarding;
REVOKE CREATE ON SCHEMA app FROM app_onboarding;

-- 21. Work orders (docs/f3.md): born and voided with their reception, moved and assigned by adding an event, which the guard checks and applies; nobody writes an order itself.
GRANT SELECT ON public.work_orders TO app_user;
DROP POLICY IF EXISTS work_orders_members ON public.work_orders;
CREATE POLICY work_orders_members ON public.work_orders
  FOR SELECT TO app_user
  USING (shop_id = (SELECT app.shop_id()) AND (SELECT app.actor_role()) IS NOT NULL);
-- A move names its order, the state it goes to, the revision its page showed, and who takes the vehicle or why; an assignment, who has it from now on, or nobody, and no state. The rest is the guard's.
GRANT SELECT, INSERT (shop_id, order_id, to_state, revision, delivered_to, reason, to_mechanic_id) ON public.work_order_events TO app_user;
DROP POLICY IF EXISTS work_order_events_members ON public.work_order_events;
CREATE POLICY work_order_events_members ON public.work_order_events
  FOR SELECT TO app_user
  USING (shop_id = (SELECT app.shop_id()) AND (SELECT app.actor_role()) IS NOT NULL);
DROP POLICY IF EXISTS work_order_events_move ON public.work_order_events;
CREATE POLICY work_order_events_move ON public.work_order_events
  FOR INSERT TO app_user
  WITH CHECK (shop_id = (SELECT app.shop_id()) AND (SELECT app.actor_role()) IS NOT NULL);

-- The move between two states, orderMove's own (src/shared/order-moves.ts; tests/db/order-moves.test.ts holds them alike); null when there is none.
CREATE OR REPLACE FUNCTION app.order_move(was public.order_state, becomes public.order_state, delivered_from public.order_state) RETURNS text
  LANGUAGE sql STABLE SET search_path = ''
  AS $$
  SELECT CASE
    WHEN was = 'entregado' THEN CASE WHEN becomes = delivered_from THEN 'reopen' END
    WHEN becomes = 'entregado' THEN CASE WHEN was = 'listo' THEN 'deliver' ELSE 'early' END
    WHEN s.goes = s.at + 1 THEN CASE WHEN was = 'aprobacion' THEN 'approve' ELSE 'advance' END
    WHEN s.goes = s.at - 1 THEN 'back' END
  FROM (SELECT array_position(enum_range(NULL::public.order_state), was) AS at,
               array_position(enum_range(NULL::public.order_state), becomes) AS goes) s
  $$;
-- Who makes each move, as can()'s moveOrder: the office all but reopening, which is the owner's and the admin's; the mechanic in charge only what goes ahead by hand.
CREATE OR REPLACE FUNCTION app.order_move_allowed(acting public.role, move text, in_charge boolean) RETURNS boolean
  LANGUAGE sql IMMUTABLE SET search_path = ''
  AS $$
  SELECT coalesce(CASE acting
    WHEN 'owner' THEN true
    WHEN 'admin' THEN true
    WHEN 'reception' THEN move <> 'reopen'
    WHEN 'mechanic' THEN move = 'advance' AND in_charge END, false)
  $$;

-- Who gives an order to whom, as can()'s assignOrder (R16): the office to anyone or to no one; a mechanic only to themselves, one that nobody has.
CREATE OR REPLACE FUNCTION app.order_assign_allowed(acting public.role, is_free boolean, to_self boolean) RETURNS boolean
  LANGUAGE sql IMMUTABLE SET search_path = ''
  AS $$ SELECT coalesce(acting IN ('owner', 'admin', 'reception') OR (acting = 'mechanic' AND is_free AND to_self), false) $$;

-- An open order of a vehicle, another than the one given: not delivered nor voided, its customer not erased (docs/f3.md, R7).
CREATE OR REPLACE FUNCTION app.open_order_of(shop uuid, vehicle uuid, except_order uuid) RETURNS uuid
  LANGUAGE sql STABLE SET search_path = ''
  AS $$
  SELECT o.id FROM public.receptions r
  JOIN public.work_orders o ON o.shop_id = r.shop_id AND o.reception_id = r.id
  JOIN public.customers c ON c.shop_id = r.shop_id AND c.id = r.customer_id
  WHERE r.shop_id = shop AND r.vehicle_id = vehicle AND o.state <> 'entregado' AND o.voided_at IS NULL
    AND c.erased_at IS NULL AND o.id IS DISTINCT FROM except_order
  ORDER BY o.since DESC LIMIT 1
  $$;

-- Each event as it is added: who and when are the database's; a move, checked under the order's lock against its page's revision, its role and what it asks, moves the order here and nowhere else.
CREATE OR REPLACE FUNCTION app.work_order_events_guard() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
  AS $$
DECLARE
  o record;
  move text;
  acting public.role := app.actor_role();
  assigns boolean := NEW.to_state IS NULL;
  a_member boolean := true;
BEGIN
  NEW.actor_id := coalesce(app.profile_id(), NEW.actor_id);
  NEW.actor_name := (SELECT p.name FROM public.profiles p WHERE p.id = NEW.actor_id);
  -- Its birth, its voiding and its mechanic's leaving are written by app.open_orders, app.receptions_order and app.memberships_orders alone: no role may name an action.
  IF NEW.action IS NOT NULL THEN
    RETURN NEW;
  END IF;
  NEW.created_at := now();
  -- Another shop's: the policy refuses the row, which says nothing of it here.
  IF app.shop_id() IS NOT NULL AND (NEW.shop_id IS DISTINCT FROM app.shop_id() OR acting IS NULL) THEN
    RETURN NEW;
  END IF;
  -- The shop held first, as whoever leaves it or is taken out does before their orders (app.memberships_orders); then who acts, as they are now.
  PERFORM 1 FROM public.shops s WHERE s.id = NEW.shop_id FOR KEY SHARE;
  acting := app.actor_role();
  -- A vehicle's reopening and its next receiving one at a time: receiving holds the vehicle too, and before its customer.
  IF NEW.to_state <> 'entregado' THEN
    PERFORM 1 FROM public.work_orders x
    JOIN public.receptions r ON r.shop_id = x.shop_id AND r.id = x.reception_id
    JOIN public.vehicles v ON v.shop_id = r.shop_id AND v.id = r.vehicle_id
    WHERE x.shop_id = NEW.shop_id AND x.id = NEW.order_id AND x.state = 'entregado' FOR NO KEY UPDATE OF v;
  END IF;
  -- The member held before the order, as leaving the shop does: one under way ends first, and then they are no member.
  IF assigns AND NEW.to_mechanic_id IS NOT NULL THEN
    PERFORM 1 FROM public.memberships m WHERE m.shop_id = NEW.shop_id AND m.profile_id = NEW.to_mechanic_id FOR KEY SHARE;
    a_member := FOUND;
  END IF;
  -- The customer held before the order, so an erasure under way ends first and misses no text (R27).
  SELECT r.vehicle_id, c.erased_at IS NOT NULL AS erased INTO o
  FROM public.work_orders x
  JOIN public.receptions r ON r.shop_id = x.shop_id AND r.id = x.reception_id
  JOIN public.customers c ON c.shop_id = r.shop_id AND c.id = r.customer_id
  WHERE x.shop_id = NEW.shop_id AND x.id = NEW.order_id
  FOR SHARE OF c;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'order_missing' USING ERRCODE = 'foreign_key_violation', CONSTRAINT = 'work_order_events_shop_id_order_id_fkey';
  END IF;
  IF o.erased THEN
    RAISE EXCEPTION 'customer_erased' USING ERRCODE = 'MB029';
  END IF;
  SELECT x.id, x.state, x.since, x.mechanic_id, x.revision, x.delivered_from, x.voided_at, o.vehicle_id INTO o
  FROM public.work_orders x WHERE x.shop_id = NEW.shop_id AND x.id = NEW.order_id FOR UPDATE;
  -- Someone moved it since this page showed it: one wins, and the other is told (docs/f3.md, "The moves").
  IF NEW.revision IS DISTINCT FROM o.revision THEN
    RAISE EXCEPTION 'order_moved' USING ERRCODE = 'MB057';
  END IF;
  IF assigns THEN
    -- Closed, or already so: no change.
    IF o.state = 'entregado' OR o.voided_at IS NOT NULL OR NEW.to_mechanic_id IS NOT DISTINCT FROM o.mechanic_id THEN
      RAISE EXCEPTION 'order_move' USING ERRCODE = 'MB058';
    END IF;
    IF app.shop_id() IS NOT NULL
       AND NOT app.order_assign_allowed(acting, o.mechanic_id IS NULL, NEW.to_mechanic_id IS NOT DISTINCT FROM app.profile_id()) THEN
      RAISE EXCEPTION 'order_move_not_allowed' USING ERRCODE = 'MB059';
    END IF;
    IF NOT a_member THEN
      RAISE EXCEPTION 'order_mechanic_missing' USING ERRCODE = 'MB064';
    END IF;
    NEW.action := CASE WHEN NEW.to_mechanic_id IS NULL THEN 'unassigned' ELSE 'assigned' END;
    NEW.to_mechanic_name := (SELECT p.name FROM public.profiles p WHERE p.id = NEW.to_mechanic_id);
    NEW.from_mechanic_id := o.mechanic_id;
    NEW.from_mechanic_name := (SELECT p.name FROM public.profiles p WHERE p.id = o.mechanic_id);
    NEW.delivered_to := NULL;
    NEW.reason := NULL;
    NEW.revision := o.revision + 1;
    UPDATE public.work_orders x SET mechanic_id = NEW.to_mechanic_id, revision = NEW.revision
    WHERE x.shop_id = NEW.shop_id AND x.id = o.id;
    RETURN NEW;
  END IF;
  move := app.order_move(o.state, NEW.to_state, o.delivered_from);
  IF move IS NULL OR o.voided_at IS NOT NULL THEN
    RAISE EXCEPTION 'order_move' USING ERRCODE = 'MB058';
  END IF;
  -- The role's, for a member; the database's owner has none.
  IF app.shop_id() IS NOT NULL AND NOT app.order_move_allowed(acting, move, o.mechanic_id IS NOT DISTINCT FROM app.profile_id()) THEN
    RAISE EXCEPTION 'order_move_not_allowed' USING ERRCODE = 'MB059';
  END IF;
  -- The day it was delivered, in Costa Rica, and never beside another open order of the same vehicle.
  IF move = 'reopen' AND (app.cr_day(o.since) <> app.cr_day(now()) OR app.open_order_of(NEW.shop_id, o.vehicle_id, o.id) IS NOT NULL) THEN
    RAISE EXCEPTION 'order_reopen_closed' USING ERRCODE = 'MB060';
  END IF;
  NEW.delivered_to := CASE WHEN move IN ('deliver', 'early') THEN nullif(btrim(NEW.delivered_to, E' \t\r\n'), '') END;
  NEW.reason := CASE WHEN move IN ('early', 'back') THEN nullif(btrim(NEW.reason, E' \t\r\n'), '') END;
  IF move IN ('deliver', 'early') AND NEW.delivered_to IS NULL THEN
    RAISE EXCEPTION 'order_delivered_to_missing' USING ERRCODE = 'check_violation', CONSTRAINT = 'work_order_events_delivered_to';
  END IF;
  IF move IN ('early', 'back') AND NEW.reason IS NULL THEN
    RAISE EXCEPTION 'order_reason_missing' USING ERRCODE = 'check_violation', CONSTRAINT = 'work_order_events_reason';
  END IF;
  NEW.action := CASE move WHEN 'deliver' THEN 'delivered' WHEN 'early' THEN 'delivered' WHEN 'back' THEN 'sent_back'
                          WHEN 'reopen' THEN 'reopened' ELSE 'moved' END;
  NEW.from_state := o.state;
  NEW.revision := o.revision + 1;
  NEW.to_mechanic_id := NULL;
  -- Its mechanic left the shop after it was delivered (R7): open again, it has nobody, and its line says so.
  IF move = 'reopen' AND o.mechanic_id IS NULL THEN
    SELECT e.to_mechanic_id, e.to_mechanic_name INTO NEW.from_mechanic_id, NEW.from_mechanic_name
    FROM public.work_order_events e
    WHERE e.shop_id = NEW.shop_id AND e.order_id = o.id AND num_nonnulls(e.to_mechanic_id, e.from_mechanic_id) > 0
    ORDER BY e.seq DESC LIMIT 1;
  END IF;
  UPDATE public.work_orders x
  SET state = NEW.to_state, since = NEW.created_at, revision = NEW.revision,
      delivered_from = CASE WHEN NEW.to_state = 'entregado' THEN o.state END
  WHERE x.shop_id = NEW.shop_id AND x.id = o.id;
  RETURN NEW;
END
$$;
CREATE OR REPLACE TRIGGER work_order_events_guard BEFORE INSERT ON public.work_order_events
  FOR EACH ROW EXECUTE FUNCTION app.work_order_events_guard();

-- Someone leaves the shop, whatever ends their membership: their open orders are left with nobody, each with its line, in that transaction (R16, R21). Before the row goes, since its key empties mechanic_id by itself; a delivered one keeps the name in its history.
CREATE OR REPLACE FUNCTION app.memberships_orders() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
  AS $$
BEGIN
  -- Held first, whoever deletes: a move or an assignment under way ends, and this sees it. No shop: a cascade, which takes its orders too.
  PERFORM 1 FROM public.shops s WHERE s.id = OLD.shop_id FOR UPDATE;
  IF NOT FOUND THEN RETURN OLD; END IF;
  WITH freed AS (
    UPDATE public.work_orders o SET mechanic_id = NULL, revision = o.revision + 1
    WHERE o.shop_id = OLD.shop_id AND o.mechanic_id = OLD.profile_id AND o.state <> 'entregado' AND o.voided_at IS NULL
    RETURNING o.id, o.revision)
  INSERT INTO public.work_order_events (shop_id, order_id, action, revision, from_mechanic_id, from_mechanic_name)
  SELECT OLD.shop_id, f.id, 'mechanic_left', f.revision, OLD.profile_id,
         -- An account deleted has no profile by now: the name its order was given with.
         coalesce((SELECT p.name FROM public.profiles p WHERE p.id = OLD.profile_id),
                  (SELECT e.to_mechanic_name FROM public.work_order_events e
                   WHERE e.shop_id = OLD.shop_id AND e.order_id = f.id AND e.to_mechanic_id = OLD.profile_id ORDER BY e.seq DESC LIMIT 1))
  FROM freed f;
  RETURN OLD;
END
$$;
CREATE OR REPLACE TRIGGER memberships_orders BEFORE DELETE ON public.memberships
  FOR EACH ROW EXECUTE FUNCTION app.memberships_orders();

-- Opens the order of each received reception without one (or of the one given), dated when it was received; none for a voided one nor an erased customer's. Run again, it finds none (R2).
CREATE OR REPLACE FUNCTION app.open_orders(only_reception uuid) RETURNS integer
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
  AS $$
DECLARE
  born record;
  opened integer := 0;
BEGIN
  FOR born IN
    INSERT INTO public.work_orders (shop_id, reception_id, since)
    SELECT r.shop_id, r.id, r.received_at
    FROM public.receptions r JOIN public.customers c ON c.shop_id = r.shop_id AND c.id = r.customer_id
    WHERE r.status = 'received' AND c.erased_at IS NULL AND (only_reception IS NULL OR r.id = only_reception)
      AND NOT EXISTS (SELECT 1 FROM public.work_orders o WHERE o.shop_id = r.shop_id AND o.reception_id = r.id)
    ON CONFLICT DO NOTHING
    RETURNING shop_id, id, reception_id, since
  LOOP
    INSERT INTO public.work_order_events (shop_id, order_id, action, to_state, revision, created_at, actor_id)
    VALUES (born.shop_id, born.id, 'created', 'recibido', 1, born.since,
            (SELECT e.actor_id FROM public.customer_events e
             WHERE e.shop_id = born.shop_id AND e.reception_id = born.reception_id AND e.action = 'reception.received' LIMIT 1));
    opened := opened + 1;
  END LOOP;
  RETURN opened;
END
$$;
-- In the transaction that receives or voids a reception, whoever writes it: the code that receives or voids names no order (R2, R8).
CREATE OR REPLACE FUNCTION app.receptions_order() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
  AS $$
BEGIN
  IF NEW.status = 'received' THEN
    PERFORM app.open_orders(NEW.id);
  ELSIF NEW.status = 'voided' THEN
    -- A delivered one is never voided: the vehicle left, and the visit happened (R8). Held, so a delivery under way ends first.
    PERFORM 1 FROM public.work_orders o WHERE o.shop_id = NEW.shop_id AND o.reception_id = NEW.id FOR UPDATE;
    IF EXISTS (SELECT 1 FROM public.work_orders o WHERE o.shop_id = NEW.shop_id AND o.reception_id = NEW.id AND o.state = 'entregado') THEN
      RAISE EXCEPTION 'order_delivered' USING ERRCODE = 'MB062';
    END IF;
    WITH ended AS (
      UPDATE public.work_orders o SET voided_at = NEW.voided_at, revision = o.revision + 1
      WHERE o.shop_id = NEW.shop_id AND o.reception_id = NEW.id AND o.voided_at IS NULL
      RETURNING o.shop_id, o.id, o.state, o.revision)
    INSERT INTO public.work_order_events (shop_id, order_id, action, from_state, revision)
    SELECT e.shop_id, e.id, 'voided', e.state, e.revision FROM ended e;
  END IF;
  RETURN NULL;
END
$$;
CREATE OR REPLACE TRIGGER receptions_order AFTER INSERT ON public.receptions
  FOR EACH ROW WHEN (NEW.status <> 'draft') EXECUTE FUNCTION app.receptions_order();
CREATE OR REPLACE TRIGGER receptions_order_change AFTER UPDATE ON public.receptions
  FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status) EXECUTE FUNCTION app.receptions_order();
-- A voiding is its reception's signal already; a delivered one's mechanic leaving the shop changes nothing anyone sees.
CREATE OR REPLACE TRIGGER live_signal AFTER UPDATE ON public.work_orders
  FOR EACH ROW WHEN (OLD.voided_at IS NOT DISTINCT FROM NEW.voided_at AND OLD.revision <> NEW.revision) EXECUTE FUNCTION app.live_signal();
-- The receptions from before, and any received between the migration and here: the triggers above hold receptions' writers until this commits, so none falls between (docs/deploy.md §5.1).
SELECT app.open_orders(NULL);

-- Each role runs only the helpers its policies and guards use, and its own jobs; mechaboard_runtime none.
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA app
  FROM PUBLIC, app_user, app_self, app_pilot, app_form, app_job, app_operator, app_guest, app_catalog, app_onboarding,
    mechaboard_runtime;
GRANT EXECUTE ON FUNCTION app.shop_id(), app.profile_id(), app.rank(public.role),
  app.manages(public.role, public.role), app.actor_role(), app.is_member(), app.hold_shop(uuid),
  app.has_owner(uuid), app.invitation_emails_per_hour(), app.member_contacts(), app.next_revision(int, int),
  app.record_invitation_email(uuid, public.invitation_email_status) TO app_user;
GRANT EXECUTE ON FUNCTION app.profile_id(), app.invitation_offer(text), app.accept_invitation(text, text),
  app.create_shop(text, text, text, text), app.shop_invitation_offer(text), app.pending_invitations(),
  app.accept_email_invitation(uuid), app.create_profile(text, text, public.role_form), app.was_removed(),
  app.admin_listed(), app.next_revision(int, int) TO app_self;
GRANT EXECUTE ON FUNCTION app.shop_invitation_offer(text), app.code_requests_since(text, text, timestamptz),
  app.sign_in_allowed(text), app.allow_signup(text, text), app.link_tries_since(text, timestamptz) TO app_guest;
-- The link's own layer (F2-J4): the page before the code, the code, the session, and what it opens.
GRANT EXECUTE ON FUNCTION app.link_gate(text, text, text), app.link_code_new(text, text, text),
  app.link_code_failed(text, uuid), app.link_code_check(text, text, text, text, boolean, text), app.link_session_end(text, text),
  app.reception_receipt(text, text, text, text), app.reception_receipt_photo(text, text, uuid, text, text),
  app.reception_accept(text, text, text, text, text, text) TO app_guest;
-- Auth's role runs the hook and nothing else of ours (its grants on auth's own tables are Supabase's).
GRANT USAGE ON SCHEMA app TO supabase_auth_admin;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA app FROM supabase_auth_admin;
GRANT EXECUTE ON FUNCTION app.before_user_created(jsonb) TO supabase_auth_admin;
GRANT EXECUTE ON FUNCTION app.profile_id(), app.aal(), app.is_admin(), app.shop_invitations_per_day(),
  app.shop_invitation_emails_per_hour(), app.admin_shops(), app.admin_names(uuid[]), app.admin_address_kind(text),
  app.record_shop_invitation_email(uuid, public.invitation_email_status), app.catalog_entries(), app.catalog_names(text),
  app.catalog_makes(), app.catalog_matches(text, public.vehicle_type), app.catalog_decided(),
  app.catalog_entry_decide(uuid, int, public.catalog_answer, text, text, text, text, boolean),
  app.catalog_name_decide(text, int, public.catalog_answer, text) TO app_operator;
GRANT EXECUTE ON FUNCTION app.pilot_requests_since(text, timestamptz), app.pilot_requests_per_hour()
  TO app_pilot;
GRANT EXECUTE ON FUNCTION app.form_key(), app.form_person() TO app_form;
GRANT EXECUTE ON FUNCTION app.job_kind(), app.delete_empty_accounts(uuid), app.delete_abandoned_accounts(),
  app.prune_auth_log(), app.pilot_ip_hashes_due(), app.queue_stray_photo_files(), app.hold_reception(uuid),
  app.notice_due_customers(int), app.erase_due_customer(uuid, uuid), app.id_checks_from() TO app_job;
GRANT EXECUTE ON FUNCTION app.invitations_open_per_shop(), app.invitations_per_hour() TO app_user;
-- Customers and vehicles (section 16): the guards' normalizers and check count run as the writer; the two ways to contacts.
GRANT EXECUTE ON FUNCTION app.strip_separators(text), app.plate_key(text, boolean), app.phone_e164(text),
  app.phone_line(text), app.id_number_key(public.id_type, text), app.search_key(text),
  app.record_id_check(public.id_type, text), app.id_checks_from(), app.customer_contacts(uuid[]),
  app.customer_conflicts(text, public.id_type, text, uuid), app.customer_email_twins(text, uuid), app.customer_due(uuid, uuid),
  app.search_customers(text, boolean, boolean), app.open_order_of_customer(uuid, uuid), app.order_name(uuid) TO app_user;
-- Receptions (section 18): the number, which refuses any caller but the guard, and the phone of whoever brought one in.
GRANT EXECUTE ON FUNCTION app.next_reception_number(uuid), app.damage_drawing(public.vehicle_type), app.damage_zones(text),
  app.damage_kinds(text, text), app.marked_kinds(jsonb, text), app.damages_ok(text, jsonb, jsonb), app.belonging_items(), app.belongings_ok(jsonb), app.without_key(jsonb, text),
  app.cr_day(timestamptz), app.hold_reception(uuid), app.open_order_of(uuid, uuid, uuid) TO app_user;
GRANT EXECUTE ON FUNCTION app.reception_contacts(uuid[]), app.correction_contacts(uuid[]), app.customer_export(uuid),
  app.photo_seen(uuid, uuid), app.photo_kept(uuid, uuid), app.customer_has_email(uuid, uuid) TO app_user;
-- Live updates (section 19): Realtime's check runs as the JWT's role, authenticated; the Data API's roles run nothing else of ours.
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA app FROM anon, authenticated;
GRANT USAGE ON SCHEMA app TO anon, authenticated;
GRANT EXECUTE ON FUNCTION app.live_allowed(text, text) TO authenticated;
-- And Storage's, for the photos' files (section 18), a customer's link's included, signed out.
GRANT EXECUTE ON FUNCTION app.photo_file_allowed(text, text), app.photo_file_gone(text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION app.link_file_allowed(text) TO anon;
-- Its own functions too: replacing one (the next bootstrap) runs its validator, which needs EXECUTE.
GRANT EXECUTE ON FUNCTION app.profile_id(), app.invitation_offer(text), app.accept_invitation(text, text),
  app.create_shop(text, text, text, text), app.shop_invitation_offer(text), app.pending_invitations(),
  app.accept_email_invitation(uuid), app.create_profile(text, text, public.role_form), app.verified_email()
  TO app_onboarding;
-- The membership guard runs as whoever writes a membership, joining a shop too; Postgres wants both even for an insert.
GRANT EXECUTE ON FUNCTION app.hold_shop(uuid), app.has_owner(uuid) TO app_onboarding;

INSERT INTO app.bootstrap_runs (version) VALUES (current_setting('app.bootstrap_version'))
  ON CONFLICT (version) DO NOTHING;

COMMIT;
