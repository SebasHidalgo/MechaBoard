-- Sign-in codes asked for, as hashes of the IP and the address: the limit before Auth is asked (docs/tenancy.md, "Sign-in codes").

-- CreateTable
CREATE TABLE "code_requests" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ip_hash" TEXT NOT NULL,
    "email_hash" TEXT NOT NULL,

    CONSTRAINT "code_requests_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "code_requests_ip_hash_shape" CHECK ("ip_hash" ~ '^[0-9a-f]{64}$'),
    CONSTRAINT "code_requests_email_hash_shape" CHECK ("email_hash" ~ '^[0-9a-f]{64}$')
);

-- CreateIndex
CREATE INDEX "code_requests_ip_hash_created_at_idx" ON "code_requests"("ip_hash", "created_at");

-- CreateIndex
CREATE INDEX "code_requests_email_hash_created_at_idx" ON "code_requests"("email_hash", "created_at");

-- CreateIndex
CREATE INDEX "code_requests_created_at_idx" ON "code_requests"("created_at");

-- Supabase's API roles see nothing; the bootstrap grants app_guest its insert.
ALTER TABLE "code_requests" ENABLE ROW LEVEL SECURITY;
