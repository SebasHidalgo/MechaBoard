-- AlterTable: each invitation email remembers the link it carried, so a link replaced by a resend can say so.
ALTER TABLE "invitation_emails" ADD COLUMN "token_hash" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "invitation_emails_token_hash_key" ON "invitation_emails"("token_hash");
