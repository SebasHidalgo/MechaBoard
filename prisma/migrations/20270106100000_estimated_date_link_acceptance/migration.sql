-- F2-J3 (docs/f2.md, R8, R10, R14): a landline shop's WhatsApp, one estimated date set after the diagnosis, and a reception pending its customer's acceptance through the link.

-- «¿Este fijo tiene WhatsApp?» for the shop's own phone: only a landline carries it (shops store 8 digits, 2 and 4 landlines).
ALTER TABLE "shops" ADD COLUMN "landline_whatsapp" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "shops" ADD CONSTRAINT "shops_landline_whatsapp" CHECK (NOT "landline_whatsapp" OR "phone" ~ '^[24]');

-- Received without a date; accepted at the counter, or pending its customer's acceptance through the link (how, the text and its version from the start; the name and the time once accepted).
ALTER TABLE "receptions" DROP CONSTRAINT "receptions_acceptance";
ALTER TABLE "receptions" ADD CONSTRAINT "receptions_acceptance" CHECK (
  CASE WHEN "status" = 'draft'
    THEN num_nonnulls("promised_at", "accepted_via", "accepted_by", "accepted_staff_id", "accepted_at", "terms_version", "terms_text") = 0
    ELSE "accepted_via" IS NOT NULL AND "terms_version" IS NOT NULL AND "terms_text" IS NOT NULL
         AND CASE WHEN "accepted_via" = 'counter'
               THEN "accepted_at" IS NOT NULL AND "accepted_staff_id" IS NOT NULL
                    AND ("accepted_by" IS NOT NULL OR "customer_snapshot" IS NULL)
               ELSE "accepted_staff_id" IS NULL
                    AND CASE WHEN "accepted_at" IS NULL THEN "accepted_by" IS NULL
                             ELSE "accepted_by" IS NOT NULL OR "customer_snapshot" IS NULL END
             END
  END) NOT VALID;
-- Looser than the rule it replaces, so every row that held that one holds this; a local stack's older rows may not (docs/deploy.md §5.1).
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM "receptions"
    WHERE "status" <> 'draft' AND ("accepted_via" IS NULL OR "terms_version" IS NULL OR "terms_text" IS NULL
      OR ("accepted_via" = 'counter' AND ("accepted_at" IS NULL OR "accepted_staff_id" IS NULL
                                          OR ("accepted_by" IS NULL AND "customer_snapshot" IS NOT NULL))))) THEN
    ALTER TABLE "receptions" VALIDATE CONSTRAINT "receptions_acceptance";
  END IF;
END
$$;
-- The text 1.1 leaves the date out and says the shop informs it after the diagnosis (src/lib/acceptance.ts); 1.0 stays for what was accepted with it.
ALTER TABLE "receptions" DROP CONSTRAINT "receptions_terms_version";
ALTER TABLE "receptions" ADD CONSTRAINT "receptions_terms_version" CHECK ("terms_version" IS NULL OR "terms_version" IN ('1.0', '1.1'));

-- Each estimated date set on a received reception, by whom and when: its history's lines.
CREATE TABLE "reception_estimates" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "shop_id" UUID NOT NULL,
    "reception_id" UUID NOT NULL,
    "actor_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "estimated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "reception_estimates_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "reception_estimates_shop_id_reception_id_created_at_idx"
  ON "reception_estimates"("shop_id", "reception_id", "created_at");
ALTER TABLE "reception_estimates" ADD CONSTRAINT "reception_estimates_shop_id_fkey" FOREIGN KEY ("shop_id") REFERENCES "shops"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "reception_estimates" ADD CONSTRAINT "reception_estimates_shop_id_reception_id_fkey" FOREIGN KEY ("shop_id", "reception_id") REFERENCES "receptions"("shop_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "reception_estimates" ENABLE ROW LEVEL SECURITY;

-- A reception already received keeps its date as its estimated date: set by whoever received it, then by each correction of it, which no longer is one.
INSERT INTO "reception_estimates" ("shop_id", "reception_id", "actor_id", "created_at", "estimated_at")
SELECT "shop_id", "id", "accepted_staff_id", "received_at",
       coalesce((SELECT (c."before" ->> 'promised_at')::timestamptz FROM "reception_corrections" c
                 WHERE c."shop_id" = r."shop_id" AND c."reception_id" = r."id" AND c."part" = 'promise'
                 ORDER BY c."created_at", c."id" LIMIT 1), "promised_at")
FROM "receptions" r
WHERE "status" <> 'draft' AND "promised_at" IS NOT NULL;
INSERT INTO "reception_estimates" ("shop_id", "reception_id", "actor_id", "created_at", "estimated_at")
SELECT "shop_id", "reception_id", "actor_id", "created_at", ("after" ->> 'promised_at')::timestamptz
FROM "reception_corrections"
WHERE "part" = 'promise' AND "after" ->> 'promised_at' IS NOT NULL;
DELETE FROM "reception_corrections" WHERE "part" = 'promise';
ALTER TABLE "reception_corrections" DROP CONSTRAINT "reception_corrections_part";
ALTER TABLE "reception_corrections" ADD CONSTRAINT "reception_corrections_part" CHECK (
  "part" IN ('brought_by', 'reported', 'reading', 'damages', 'belongings'));
