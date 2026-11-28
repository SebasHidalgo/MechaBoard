-- The invitations table holds its own rules (docs/tenancy.md, "Invitations"). The existing rows are
-- checked first: one that breaks a rule stops the migration, with the rule's name, how many rows break
-- it and how to find them. The whole migration is one transaction: a stop applies none of it.
DO $$
DECLARE
  n bigint;
BEGIN
  SELECT count(*) INTO n FROM "invitations"
  WHERE "email" <> lower("email") OR "email" ~ '^[[:space:]]|[[:space:]]$' OR "email" = '';
  IF n > 0 THEN
    RAISE EXCEPTION 'invitations: % row(s) hold an address that is not lower-case and trimmed (rule invitations_email_normalized). The app never wrote them: find them with SELECT id, shop_id FROM invitations WHERE email <> lower(email) OR email ~ ''^[[:space:]]|[[:space:]]$'' OR email = '''', delete them (their fields are fixed), then mark this migration rolled back and deploy again (docs/deploy.md, section 5).', n;
  END IF;
  SELECT count(*) INTO n FROM "invitations" WHERE "expires_at" <= "created_at";
  IF n > 0 THEN
    RAISE EXCEPTION 'invitations: % row(s) expire before they were created (rule invitations_expires_after_created). The app never wrote them: find them with SELECT id, shop_id FROM invitations WHERE expires_at <= created_at, delete them (their fields are fixed), then mark this migration rolled back and deploy again (docs/deploy.md, section 5).', n;
  END IF;
  SELECT count(*) INTO n FROM "invitations" WHERE ("accepted_at" IS NULL) <> ("accepted_by" IS NULL);
  IF n > 0 THEN
    RAISE EXCEPTION 'invitations: % row(s) have accepted_at without accepted_by, or the reverse (rule invitations_accepted_pair). The app never wrote them: find them with SELECT id, shop_id FROM invitations WHERE (accepted_at IS NULL) <> (accepted_by IS NULL), delete them, then mark this migration rolled back and deploy again (docs/deploy.md, section 5).', n;
  END IF;
  SELECT count(*) INTO n FROM "invitations" WHERE ("revoked_at" IS NULL) <> ("revoked_by" IS NULL);
  IF n > 0 THEN
    RAISE EXCEPTION 'invitations: % row(s) have revoked_at without revoked_by, or the reverse (rule invitations_revoked_pair). The app never wrote them: find them with SELECT id, shop_id FROM invitations WHERE (revoked_at IS NULL) <> (revoked_by IS NULL), delete them, then mark this migration rolled back and deploy again (docs/deploy.md, section 5).', n;
  END IF;
  SELECT count(*) INTO n FROM "invitations" WHERE "accepted_at" IS NOT NULL AND "revoked_at" IS NOT NULL;
  IF n > 0 THEN
    RAISE EXCEPTION 'invitations: % row(s) are both accepted and revoked (rule invitations_accepted_or_revoked). The app never wrote them: find them with SELECT id, shop_id FROM invitations WHERE accepted_at IS NOT NULL AND revoked_at IS NOT NULL, delete them, then mark this migration rolled back and deploy again (docs/deploy.md, section 5).', n;
  END IF;
END
$$;

-- AlterTable: set by the database when a new invitation for the same address takes an expired one's
-- place (prisma/sql/bootstrap.sql, invitations_supersede); an expired invitation's link still says so.
ALTER TABLE "invitations" ADD COLUMN "superseded_at" TIMESTAMPTZ(6);

-- Backfill: an expired open email invitation that a later one for its address already replaced is
-- superseded from that later one's creation, as the trigger does from now on.
UPDATE "invitations" AS i
SET "superseded_at" = (
  SELECT min(n."created_at") FROM "invitations" n
  WHERE n."shop_id" = i."shop_id" AND n."email" = i."email"
    AND (n."created_at", n."id") > (i."created_at", i."id"))
WHERE i."email" IS NOT NULL AND i."accepted_at" IS NULL AND i."revoked_at" IS NULL
  AND i."expires_at" <= now()
  AND EXISTS (
    SELECT 1 FROM "invitations" n
    WHERE n."shop_id" = i."shop_id" AND n."email" = i."email"
      AND (n."created_at", n."id") > (i."created_at", i."id"));

-- Checked after the backfill, on exactly what the index below counts: two invitations for one
-- address and shop still open. Only a person can choose which one goes. The migration runs as one
-- transaction, so stopping here also undoes the column and the backfill.
DO $$
DECLARE
  n bigint;
BEGIN
  SELECT count(*) INTO n FROM (
    SELECT 1 FROM "invitations"
    WHERE "email" IS NOT NULL AND "accepted_at" IS NULL AND "revoked_at" IS NULL AND "superseded_at" IS NULL
    GROUP BY "shop_id", "email" HAVING count(*) > 1
  ) d;
  IF n > 0 THEN
    RAISE EXCEPTION 'invitations: % address(es) have two open invitations in one shop (rule invitations_open_email_key). Find them with SELECT id, shop_id, created_at FROM invitations WHERE email IS NOT NULL AND accepted_at IS NULL AND revoked_at IS NULL AND (shop_id, email) IN (SELECT shop_id, email FROM invitations WHERE email IS NOT NULL AND accepted_at IS NULL AND revoked_at IS NULL GROUP BY 1, 2 HAVING count(*) > 1), revoke all but one with UPDATE invitations SET revoked_at = now(), revoked_by = invited_by WHERE id = <id>, then mark this migration rolled back and deploy again (docs/deploy.md, section 5).', n;
  END IF;
END
$$;

-- The rules, checked above.
ALTER TABLE "invitations"
  ADD CONSTRAINT "invitations_email_normalized"
    CHECK ("email" = lower("email") AND "email" !~ '^[[:space:]]|[[:space:]]$' AND "email" <> ''),
  ADD CONSTRAINT "invitations_expires_after_created" CHECK ("expires_at" > "created_at"),
  ADD CONSTRAINT "invitations_accepted_pair" CHECK (("accepted_at" IS NULL) = ("accepted_by" IS NULL)),
  ADD CONSTRAINT "invitations_revoked_pair" CHECK (("revoked_at" IS NULL) = ("revoked_by" IS NULL)),
  ADD CONSTRAINT "invitations_accepted_or_revoked" CHECK ("accepted_at" IS NULL OR "revoked_at" IS NULL);

-- CreateIndex: one open invitation per address and shop.
CREATE UNIQUE INDEX "invitations_open_email_key" ON "invitations"("shop_id", "email") WHERE (email IS NOT NULL AND accepted_at IS NULL AND revoked_at IS NULL AND superseded_at IS NULL);
