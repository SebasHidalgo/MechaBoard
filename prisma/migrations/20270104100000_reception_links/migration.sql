-- F2-J: the customer's link to their reception (docs/f2.md, R10): only the token's hash is kept; the database sets who, when and its 30 days.
CREATE TABLE "reception_links" (
    "shop_id" UUID NOT NULL,
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "reception_id" UUID NOT NULL,
    "token_hash" TEXT NOT NULL,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "revoked_at" TIMESTAMPTZ(6),
    "revoked_by" UUID,

    CONSTRAINT "reception_links_pkey" PRIMARY KEY ("shop_id", "id"),
    CONSTRAINT "reception_links_token_hash" CHECK ("token_hash" ~ '^[0-9a-f]{64}$'),
    CONSTRAINT "reception_links_revoked" CHECK ("revoked_by" IS NULL OR "revoked_at" IS NOT NULL)
);

CREATE UNIQUE INDEX "reception_links_token_hash_key" ON "reception_links"("token_hash");
-- One live link per reception: a new one revokes the one before.
CREATE UNIQUE INDEX "reception_links_live_key" ON "reception_links"("shop_id", "reception_id") WHERE "revoked_at" IS NULL;
CREATE INDEX "reception_links_shop_id_reception_id_idx" ON "reception_links"("shop_id", "reception_id");

ALTER TABLE "reception_links" ADD CONSTRAINT "reception_links_shop_id_fkey" FOREIGN KEY ("shop_id") REFERENCES "shops"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "reception_links" ADD CONSTRAINT "reception_links_shop_id_reception_id_fkey" FOREIGN KEY ("shop_id", "reception_id") REFERENCES "receptions"("shop_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "reception_links" ENABLE ROW LEVEL SECURITY;

-- A customer's link tried and not found: an IP's hash only, kept an hour, for the limit on how fast links are tried.
CREATE TABLE "link_tries" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
    "ip_hash" TEXT NOT NULL,

    CONSTRAINT "link_tries_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "link_tries_ip_hash_created_at_idx" ON "link_tries"("ip_hash", "created_at");
CREATE INDEX "link_tries_created_at_idx" ON "link_tries"("created_at");

ALTER TABLE "link_tries" ENABLE ROW LEVEL SECURITY;

-- A key for Storage, minted by the server when a counted try found its link: its hash only, two minutes long.
CREATE TABLE "link_file_keys" (
    "key_hash" TEXT NOT NULL,
    "link_hash" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "link_file_keys_pkey" PRIMARY KEY ("key_hash"),
    CONSTRAINT "link_file_keys_key_hash" CHECK ("key_hash" ~ '^[0-9a-f]{64}$')
);

CREATE INDEX "link_file_keys_link_hash_idx" ON "link_file_keys"("link_hash");
CREATE INDEX "link_file_keys_expires_at_idx" ON "link_file_keys"("expires_at");

ALTER TABLE "link_file_keys" ADD CONSTRAINT "link_file_keys_link_hash_fkey" FOREIGN KEY ("link_hash") REFERENCES "reception_links"("token_hash") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "link_file_keys" ENABLE ROW LEVEL SECURITY;
