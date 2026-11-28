-- An invitation email points to an invitation of its own shop: a composite foreign key replaces the
-- check the invitation_emails_log trigger made (MB009). The existing rows are checked first.
DO $$
DECLARE
  n bigint;
BEGIN
  SELECT count(*) INTO n
  FROM "invitation_emails" e JOIN "invitations" i ON i."id" = e."invitation_id"
  WHERE i."shop_id" <> e."shop_id";
  IF n > 0 THEN
    RAISE EXCEPTION 'invitation_emails: % row(s) point to another shop''s invitation (rule invitation_emails_shop_id_invitation_id_fkey). They are only a count of sends: find them with SELECT e.id FROM invitation_emails e JOIN invitations i ON i.id = e.invitation_id WHERE i.shop_id <> e.shop_id, delete them, then run pnpm exec prisma migrate resolve --rolled-back 20261128110000_invitation_email_shop and pnpm db:deploy again.', n;
  END IF;
END
$$;

-- CreateIndex: what the foreign key points to.
CREATE UNIQUE INDEX "invitations_shop_id_id_key" ON "invitations"("shop_id", "id");

-- DropForeignKey
ALTER TABLE "invitation_emails" DROP CONSTRAINT "invitation_emails_invitation_id_fkey";

-- AddForeignKey
ALTER TABLE "invitation_emails" ADD CONSTRAINT "invitation_emails_shop_id_invitation_id_fkey" FOREIGN KEY ("shop_id", "invitation_id") REFERENCES "invitations"("shop_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- CreateIndex: the foreign key's side, for the cascade and the team page's last email.
CREATE INDEX "invitation_emails_shop_id_invitation_id_idx" ON "invitation_emails"("shop_id", "invitation_id");

-- AlterTable: a row's time is the database's clock when it is written, not its transaction's start,
-- so two resends at once keep their order (the newest one's link is the one that stays).
ALTER TABLE "invitation_emails" ALTER COLUMN "sent_at" SET DEFAULT clock_timestamp();
