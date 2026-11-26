-- CreateEnum: an invitation email is pending until the send after the commit answers.
CREATE TYPE "invitation_email_status" AS ENUM ('pending', 'sent', 'failed');

-- AlterTable: rows from before were sent inside their transaction; new ones start pending.
ALTER TABLE "invitation_emails" ADD COLUMN "status" "invitation_email_status" NOT NULL DEFAULT 'sent';
ALTER TABLE "invitation_emails" ALTER COLUMN "status" SET DEFAULT 'pending';
