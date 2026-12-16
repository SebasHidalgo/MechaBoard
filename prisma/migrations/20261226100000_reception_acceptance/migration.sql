-- F2-H: receiving at the counter (docs/f2.md, R8's step 8, R14, R18): the promise, the acceptance, and the trail's link to the reception.
CREATE TYPE "reception_acceptance" AS ENUM ('counter', 'link');

ALTER TABLE "receptions"
  ADD COLUMN "promised_at" TIMESTAMPTZ(6),
  ADD COLUMN "accepted_via" "reception_acceptance",
  ADD COLUMN "accepted_by" TEXT,
  ADD COLUMN "accepted_staff_id" UUID,
  ADD COLUMN "accepted_at" TIMESTAMPTZ(6),
  ADD COLUMN "terms_version" TEXT,
  ADD COLUMN "terms_text" TEXT;

-- A draft has none of it; a received one has the promise, how and when it was accepted, the text and its version, the member for the counter, and who accepted unless erased (R16).
ALTER TABLE "receptions" ADD CONSTRAINT "receptions_acceptance" CHECK (
  CASE WHEN "status" = 'draft'
    THEN num_nonnulls("promised_at", "accepted_via", "accepted_by", "accepted_staff_id", "accepted_at", "terms_version", "terms_text") = 0
    ELSE "promised_at" IS NOT NULL AND "accepted_via" IS NOT NULL AND "accepted_at" IS NOT NULL AND "terms_version" IS NOT NULL
         AND "terms_text" IS NOT NULL
         AND ("accepted_via" = 'link' OR "accepted_staff_id" IS NOT NULL)
         AND ("accepted_by" IS NOT NULL OR "customer_snapshot" IS NULL)
  END) NOT VALID;

-- Nothing received before F2-H; when a database holds such rows it stays unvalidated for docs/deploy.md §5's check.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "receptions" WHERE "status" <> 'draft') THEN
    ALTER TABLE "receptions" VALIDATE CONSTRAINT "receptions_acceptance";
  END IF;
END
$$;
-- Promised not before the receipt, and within a year of it.
ALTER TABLE "receptions" ADD CONSTRAINT "receptions_promised_at" CHECK (
  "promised_at" IS NULL OR ("promised_at" >= "received_at" AND "promised_at" < "received_at" + interval '1 year'));
ALTER TABLE "receptions" ADD CONSTRAINT "receptions_accepted_by" CHECK (
  "accepted_by" IS NULL OR (char_length("accepted_by") BETWEEN 1 AND 120 AND "accepted_by" = btrim("accepted_by", E' \t\r\n')));
-- The acceptance texts published (src/lib/acceptance.ts): a new version is added here.
ALTER TABLE "receptions" ADD CONSTRAINT "receptions_terms_version" CHECK ("terms_version" IS NULL OR "terms_version" IN ('1.0'));
-- The text as the customer read it, with the shop's name then (R18): a rename never changes a receipt.
ALTER TABLE "receptions" ADD CONSTRAINT "receptions_terms_text" CHECK ("terms_text" IS NULL OR char_length("terms_text") BETWEEN 1 AND 2000);

-- A trail line names its reception once received (F2-H); a received reception is never deleted but with its shop.
ALTER TABLE "customer_events" ADD COLUMN "reception_id" UUID;
CREATE INDEX "customer_events_shop_id_reception_id_idx" ON "customer_events"("shop_id", "reception_id");
ALTER TABLE "customer_events" ADD CONSTRAINT "customer_events_shop_id_reception_id_fkey"
  FOREIGN KEY ("shop_id", "reception_id") REFERENCES "receptions"("shop_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;
