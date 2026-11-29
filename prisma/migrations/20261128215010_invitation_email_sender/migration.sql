-- Each invitation email records who sent it (the bootstrap's invitation_emails_sender writes it), so
-- only that sender records its answer. Nullable: rows from before have no sender, and any member may
-- still record theirs. A new column only: no existing row changes, so there is nothing to check.
ALTER TABLE "invitation_emails" ADD COLUMN "sent_by" UUID;
