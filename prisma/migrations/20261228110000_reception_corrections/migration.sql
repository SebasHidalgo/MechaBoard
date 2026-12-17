-- F2-H2: a received reception corrected or voided (docs/f2.md, R12): each correction from what to what, and who voided it, when and why.
ALTER TABLE "receptions"
  ADD COLUMN "voided_at" TIMESTAMPTZ(6),
  ADD COLUMN "voided_by" UUID,
  ADD COLUMN "void_reason" TEXT;

-- Voided ones only, with when; and why, unless its customer was erased (R16). None was voided before F2-H2.
ALTER TABLE "receptions" ADD CONSTRAINT "receptions_voided" CHECK (
  CASE WHEN "status" = 'voided'
    THEN "voided_at" IS NOT NULL AND ("void_reason" IS NOT NULL OR "customer_snapshot" IS NULL)
    ELSE num_nonnulls("voided_at", "voided_by", "void_reason") = 0
  END);
ALTER TABLE "receptions" ADD CONSTRAINT "receptions_void_reason" CHECK (
  "void_reason" IS NULL OR (char_length("void_reason") BETWEEN 1 AND 300 AND "void_reason" = btrim("void_reason", E' \t\r\n')));

-- One row per part a member corrected; who brought it's phone apart, for the roles that see contacts.
CREATE TABLE "reception_corrections" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "shop_id" UUID NOT NULL,
    "reception_id" UUID NOT NULL,
    "actor_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "part" TEXT NOT NULL,
    "before" JSONB NOT NULL,
    "after" JSONB NOT NULL,
    "phone_before" TEXT,
    "phone_after" TEXT,

    CONSTRAINT "reception_corrections_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "reception_corrections_part" CHECK (
      "part" IN ('brought_by', 'reported', 'reading', 'damages', 'belongings', 'promise')),
    CONSTRAINT "reception_corrections_sides" CHECK (jsonb_typeof("before") = 'object' AND jsonb_typeof("after") = 'object'),
    CONSTRAINT "reception_corrections_phones" CHECK ("part" = 'brought_by' OR num_nonnulls("phone_before", "phone_after") = 0)
);

CREATE INDEX "reception_corrections_shop_id_reception_id_created_at_idx"
  ON "reception_corrections"("shop_id", "reception_id", "created_at");

ALTER TABLE "reception_corrections" ADD CONSTRAINT "reception_corrections_shop_id_fkey" FOREIGN KEY ("shop_id") REFERENCES "shops"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "reception_corrections" ADD CONSTRAINT "reception_corrections_shop_id_reception_id_fkey" FOREIGN KEY ("shop_id", "reception_id") REFERENCES "receptions"("shop_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "reception_corrections" ENABLE ROW LEVEL SECURITY;
