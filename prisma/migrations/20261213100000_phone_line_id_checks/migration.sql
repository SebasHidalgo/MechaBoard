-- F2-D2 (docs/f2.md): a phone's line by SUTEL's plan, WhatsApp by the line, and reception's identification checks counted.

CREATE TYPE "phone_line" AS ENUM ('mobile', 'landline', 'unknown');
ALTER TABLE "customers" ADD COLUMN "phone_line" "phone_line";

-- Rows already there, with the triggers off: no date moves and the trail records nothing anyone did.
ALTER TABLE "customers" DISABLE TRIGGER USER;
UPDATE "customers" SET "phone_line" = CASE
    WHEN "phone" ~ '^\+506[24]' THEN 'landline'
    WHEN "phone" ~ '^\+506[5-8]' THEN 'mobile'
    ELSE 'unknown' END::"phone_line"
  WHERE "phone" IS NOT NULL;
UPDATE "customers" SET "has_whatsapp" = true WHERE "phone_line" <> 'landline' AND NOT "has_whatsapp";
ALTER TABLE "customers" ENABLE TRIGGER USER;

-- 2 and 4 are landlines (fixed and IP fixed), 5 to 8 mobiles; 3 is reserved and another country's cannot be told.
ALTER TABLE "customers" ADD CONSTRAINT "customers_phone_line" CHECK ("phone_line" IS NOT DISTINCT FROM (CASE
    WHEN "phone" IS NULL THEN NULL
    WHEN "phone" ~ '^\+506[24]' THEN 'landline'
    WHEN "phone" ~ '^\+506[5-8]' THEN 'mobile'
    ELSE 'unknown' END)::"phone_line");
-- Only a landline may lack WhatsApp; an erased customer has neither (customers_erased).
ALTER TABLE "customers" ADD CONSTRAINT "customers_whatsapp_line"
  CHECK ("phone_line" IS NULL OR "phone_line" = 'landline' OR "has_whatsapp");

-- One row per identification a person checked in a shop, by its hash, kept a day: reception's guessing limit.
CREATE TABLE "customer_id_checks" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "shop_id" UUID NOT NULL,
    "profile_id" UUID NOT NULL,
    "id_hash" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),

    CONSTRAINT "customer_id_checks_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "customer_id_checks_hash" CHECK ("id_hash" ~ '^[0-9a-f]{64}$')
);

CREATE INDEX "customer_id_checks_shop_id_profile_id_created_at_idx"
  ON "customer_id_checks"("shop_id", "profile_id", "created_at");

ALTER TABLE "customer_id_checks" ADD CONSTRAINT "customer_id_checks_shop_id_fkey" FOREIGN KEY ("shop_id") REFERENCES "shops"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "customer_id_checks" ADD CONSTRAINT "customer_id_checks_profile_id_fkey" FOREIGN KEY ("profile_id") REFERENCES "profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "customer_id_checks" ENABLE ROW LEVEL SECURITY;
