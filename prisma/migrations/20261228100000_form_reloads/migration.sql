-- F2-H2: a reload's values get a store of their own (docs/forms.md, "A reload's values"): one person's, ten minutes, a limit per person.
CREATE TABLE "form_reloads" (
    "key" TEXT NOT NULL,
    "person" UUID NOT NULL,
    "sealed" BYTEA NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(6) NOT NULL DEFAULT (now() + '00:10:00'::interval),

    CONSTRAINT "form_reloads_pkey" PRIMARY KEY ("key"),
    CONSTRAINT "form_reloads_key_shape" CHECK ("key" ~ '^[0-9a-f]{64}$'),
    CONSTRAINT "form_reloads_sealed" CHECK (octet_length("sealed") BETWEEN 1 AND 48000)
);

CREATE INDEX "form_reloads_person_expires_at_idx" ON "form_reloads"("person", "expires_at");
CREATE INDEX "form_reloads_expires_at_idx" ON "form_reloads"("expires_at");

ALTER TABLE "form_reloads" ENABLE ROW LEVEL SECURITY;
