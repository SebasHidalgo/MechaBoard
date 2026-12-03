-- Each form's rules on its table too: NOT VALID, then validated where no old row breaks them (docs/deploy.md, "F1-J's database changes").

-- The pilot form (src/lib/pilot.ts): never stricter, since char_length counts code points and JS's length units.
ALTER TABLE "pilot_requests"
  ADD CONSTRAINT "pilot_requests_name"
    CHECK (char_length("name") BETWEEN 1 AND 80 AND "name" = btrim("name", E' \t\r\n')) NOT VALID,
  ADD CONSTRAINT "pilot_requests_shop"
    CHECK (char_length("shop") BETWEEN 1 AND 120 AND "shop" = btrim("shop", E' \t\r\n')) NOT VALID,
  ADD CONSTRAINT "pilot_requests_whatsapp" CHECK ("whatsapp" ~ '^[5-8][0-9]{3}-[0-9]{4}$') NOT VALID,
  ADD CONSTRAINT "pilot_requests_mechanics"
    CHECK ("mechanics" IN ('1-2', '3-5', '6-10', '11+')) NOT VALID;

-- A shop's details, as app.create_shop checks them when it is made (newShopSchema).
ALTER TABLE "shops"
  ADD CONSTRAINT "shops_name"
    CHECK (char_length("name") BETWEEN 1 AND 120 AND "name" = btrim("name", E' \t\r\n')) NOT VALID,
  ADD CONSTRAINT "shops_phone" CHECK ("phone" ~ '^[2-8][0-9]{3}-[0-9]{4}$') NOT VALID;

-- A person's own row: a name, an optional Costa Rican phone, and the address invitations match on.
ALTER TABLE "profiles"
  ADD CONSTRAINT "profiles_name"
    CHECK (char_length("name") BETWEEN 1 AND 120 AND "name" = btrim("name", E' \t\r\n')) NOT VALID,
  ADD CONSTRAINT "profiles_phone" CHECK ("phone" IS NULL OR "phone" ~ '^[2-8][0-9]{3}-[0-9]{4}$') NOT VALID,
  ADD CONSTRAINT "profiles_email_normalized"
    CHECK ("email" IS NULL OR ("email" = lower("email") AND "email" !~ '^[[:space:]]|[[:space:]]$' AND "email" <> '')) NOT VALID;

-- An invitation's address: one @ between two parts, no spaces, at most 254 characters, as sign-in takes.
ALTER TABLE "invitations"
  ADD CONSTRAINT "invitations_email_shape"
    CHECK ("email" IS NULL OR (char_length("email") <= 254 AND "email" ~ '^[^@[:space:]]+@[^@[:space:]]+$')) NOT VALID;

-- A rule some old row breaks stays NOT VALID: it still holds for every row written from now on, that one's updates too.
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT c.conname AS name, t.relname AS tbl
    FROM pg_constraint c JOIN pg_class t ON t.oid = c.conrelid
    WHERE NOT c.convalidated AND c.conname IN (
      'pilot_requests_name', 'pilot_requests_shop', 'pilot_requests_whatsapp', 'pilot_requests_mechanics',
      'shops_name', 'shops_phone', 'profiles_name', 'profiles_phone', 'profiles_email_normalized',
      'invitations_email_shape')
  LOOP
    BEGIN
      EXECUTE format('ALTER TABLE %I VALIDATE CONSTRAINT %I', r.tbl, r.name);
    EXCEPTION WHEN check_violation THEN
      RAISE NOTICE '%: some existing rows break it; it holds for new writes only (docs/deploy.md).', r.name;
    END;
  END LOOP;
END
$$;
