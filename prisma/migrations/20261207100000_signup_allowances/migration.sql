-- A sign-up the server allowed for a team link, kept ten minutes as hashes for Auth's hook to find (docs/tenancy.md, "Sign-in codes").

-- CreateTable
CREATE TABLE "signup_allowances" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(6) NOT NULL DEFAULT (CURRENT_TIMESTAMP + '10 minutes'::interval),
    "link_hash" TEXT NOT NULL,
    "email_hash" TEXT,
    "ip_hash" TEXT,

    CONSTRAINT "signup_allowances_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "signup_allowances_link_hash_shape" CHECK ("link_hash" ~ '^[0-9a-f]{64}$'),
    CONSTRAINT "signup_allowances_email_hash_shape" CHECK ("email_hash" IS NULL OR "email_hash" ~ '^[0-9a-f]{64}$'),
    CONSTRAINT "signup_allowances_ip_hash_shape" CHECK ("ip_hash" IS NULL OR "ip_hash" ~ '^[0-9a-f]{64}$'),
    CONSTRAINT "signup_allowances_one_key" CHECK ("email_hash" IS NOT NULL OR "ip_hash" IS NOT NULL)
);

-- CreateIndex
CREATE INDEX "signup_allowances_email_hash_idx" ON "signup_allowances"("email_hash");

-- CreateIndex
CREATE INDEX "signup_allowances_ip_hash_idx" ON "signup_allowances"("ip_hash");

-- CreateIndex
CREATE INDEX "signup_allowances_expires_at_idx" ON "signup_allowances"("expires_at");

-- Supabase's API roles see nothing; the bootstrap gives app_guest its writer (app.allow_signup) and Auth's hook its reader.
ALTER TABLE "signup_allowances" ENABLE ROW LEVEL SECURITY;
