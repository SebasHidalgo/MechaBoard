-- F2-J4: a code by email before the customer's page, then a short session (docs/f2.md, R10); the link's own layer, which F4's quotes reuse.
CREATE TABLE "link_codes" (
    "shop_id" UUID NOT NULL,
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "link_id" UUID NOT NULL,
    "code_hash" TEXT NOT NULL,
    "email_hash" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "tries" SMALLINT NOT NULL DEFAULT 0,
    "used_at" TIMESTAMPTZ(6),
    "failed" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "link_codes_pkey" PRIMARY KEY ("shop_id", "id"),
    CONSTRAINT "link_codes_code_hash" CHECK ("code_hash" ~ '^[0-9a-f]{64}$'),
    CONSTRAINT "link_codes_email_hash" CHECK ("email_hash" ~ '^[0-9a-f]{64}$'),
    CONSTRAINT "link_codes_tries" CHECK ("tries" BETWEEN 0 AND 5),
    CONSTRAINT "link_codes_expires_at" CHECK ("expires_at" = "created_at" + interval '10 minutes')
);

CREATE INDEX "link_codes_shop_id_link_id_created_at_idx" ON "link_codes"("shop_id", "link_id", "created_at");
CREATE INDEX "link_codes_created_at_idx" ON "link_codes"("created_at");

ALTER TABLE "link_codes" ADD CONSTRAINT "link_codes_shop_id_fkey" FOREIGN KEY ("shop_id") REFERENCES "shops"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "link_codes" ADD CONSTRAINT "link_codes_shop_id_link_id_fkey" FOREIGN KEY ("shop_id", "link_id") REFERENCES "reception_links"("shop_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "link_codes" ENABLE ROW LEVEL SECURITY;

-- One browser's session on one link: only its token's hash, the address's hash the code went to, 30 minutes fixed.
CREATE TABLE "link_sessions" (
    "shop_id" UUID NOT NULL,
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "link_id" UUID NOT NULL,
    "token_hash" TEXT NOT NULL,
    "email_hash" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "ended_at" TIMESTAMPTZ(6),

    CONSTRAINT "link_sessions_pkey" PRIMARY KEY ("shop_id", "id"),
    CONSTRAINT "link_sessions_token_hash" CHECK ("token_hash" ~ '^[0-9a-f]{64}$'),
    CONSTRAINT "link_sessions_email_hash" CHECK ("email_hash" ~ '^[0-9a-f]{64}$'),
    CONSTRAINT "link_sessions_expires_at" CHECK ("expires_at" = "created_at" + interval '30 minutes')
);

CREATE UNIQUE INDEX "link_sessions_token_hash_key" ON "link_sessions"("token_hash");
CREATE INDEX "link_sessions_shop_id_link_id_idx" ON "link_sessions"("shop_id", "link_id");
CREATE INDEX "link_sessions_expires_at_idx" ON "link_sessions"("expires_at");

ALTER TABLE "link_sessions" ADD CONSTRAINT "link_sessions_shop_id_fkey" FOREIGN KEY ("shop_id") REFERENCES "shops"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "link_sessions" ADD CONSTRAINT "link_sessions_shop_id_link_id_fkey" FOREIGN KEY ("shop_id", "link_id") REFERENCES "reception_links"("shop_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "link_sessions" ENABLE ROW LEVEL SECURITY;

-- The address the code went to, kept with the acceptance through the link (R16's evidence after an erasure).
ALTER TABLE "receptions" ADD COLUMN "accepted_email" TEXT;
ALTER TABLE "receptions" ADD CONSTRAINT "receptions_accepted_email" CHECK (
  "accepted_email" IS NULL OR ("accepted_via" = 'link' AND "accepted_at" IS NOT NULL AND char_length("accepted_email") BETWEEN 3 AND 254));
ALTER TABLE "reception_evidence" ADD COLUMN "accepted_email" TEXT;
