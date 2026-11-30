-- One-time form tokens (docs/forms.md): a submission's key and its sealed answer, never the token.
CREATE TABLE "form_submissions" (
    "key" TEXT NOT NULL,
    "answer" BYTEA,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(6) NOT NULL DEFAULT (now() + '1 day'::interval),

    CONSTRAINT "form_submissions_pkey" PRIMARY KEY ("key"),
    CONSTRAINT "form_submissions_key_shape" CHECK ("key" ~ '^[0-9a-f]{64}$')
);

CREATE INDEX "form_submissions_expires_at_idx" ON "form_submissions"("expires_at");

ALTER TABLE "form_submissions" ENABLE ROW LEVEL SECURITY;
