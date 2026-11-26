-- AlterTable: an invitation may be bound to an address; a profile remembers the address it signed up with.
ALTER TABLE "invitations" ADD COLUMN "email" TEXT;
ALTER TABLE "profiles" ADD COLUMN "email" TEXT;

-- AlterTable: a masked detail on trail records (the invited address, never in full).
ALTER TABLE "membership_events" ADD COLUMN "detail" TEXT;

-- CreateTable: one row per email sent, for the limit per shop and hour.
CREATE TABLE "invitation_emails" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "shop_id" UUID NOT NULL,
    "invitation_id" UUID NOT NULL,
    "sent_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "invitation_emails_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "invitation_emails_shop_id_sent_at_idx" ON "invitation_emails"("shop_id", "sent_at");

-- AddForeignKey
ALTER TABLE "invitation_emails" ADD CONSTRAINT "invitation_emails_shop_id_fkey" FOREIGN KEY ("shop_id") REFERENCES "shops"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invitation_emails" ADD CONSTRAINT "invitation_emails_invitation_id_fkey" FOREIGN KEY ("invitation_id") REFERENCES "invitations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- RLS from the first moment; grants, policies and triggers live in prisma/sql/bootstrap.sql.
ALTER TABLE "invitation_emails" ENABLE ROW LEVEL SECURITY;
