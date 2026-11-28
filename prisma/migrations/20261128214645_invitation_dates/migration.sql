-- An invitation's expiry is the database's: 7 days after it is made. The bootstrap's invitations_dates
-- sets both dates on every invitation a member writes; this default serves the app's writes, which no
-- longer send the expiry. A default only: no existing row changes, so there is nothing to check.
ALTER TABLE "invitations" ALTER COLUMN "expires_at" SET DEFAULT (CURRENT_TIMESTAMP + '7 days'::interval);
