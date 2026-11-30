-- A one-time token lives as long as a sign-in code: 10 minutes (docs/forms.md). Existing rows keep theirs.
ALTER TABLE "form_submissions" ALTER COLUMN "expires_at" SET DEFAULT (now() + '00:10:00'::interval);
