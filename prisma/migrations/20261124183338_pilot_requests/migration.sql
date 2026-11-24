-- CreateTable
CREATE TABLE "pilot_requests" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "name" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "whatsapp" TEXT NOT NULL,
    "mechanics" TEXT NOT NULL,
    "consent_at" TIMESTAMPTZ(6) NOT NULL,
    "privacy_version" TEXT NOT NULL,
    "ip_hash" TEXT NOT NULL,

    CONSTRAINT "pilot_requests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "pilot_requests_ip_hash_created_at_idx" ON "pilot_requests"("ip_hash", "created_at");

-- No policies: Supabase's public API roles see nothing; only the server's owner connection reads and writes.
ALTER TABLE "pilot_requests" ENABLE ROW LEVEL SECURITY;
