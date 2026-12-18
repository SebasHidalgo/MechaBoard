-- F2-I: an erased customer's received reception keeps its evidence, for the owner and the admin, until it is 12 months old (R16).
CREATE TABLE "reception_evidence" (
    "shop_id" UUID NOT NULL,
    "reception_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
    "kept_until" TIMESTAMPTZ(6) NOT NULL,
    "reported" TEXT,
    "belongings" JSONB,
    "belongings_note" TEXT,
    "damages" JSONB,
    "accepted_by" TEXT,

    CONSTRAINT "reception_evidence_pkey" PRIMARY KEY ("shop_id", "reception_id"),
    CONSTRAINT "reception_evidence_kept" CHECK ("kept_until" > "created_at"),
    CONSTRAINT "reception_evidence_lists" CHECK (
      ("belongings" IS NULL OR jsonb_typeof("belongings") = 'array')
      AND ("damages" IS NULL OR jsonb_typeof("damages") = 'array'))
);

CREATE INDEX "reception_evidence_kept_until_idx" ON "reception_evidence"("kept_until");

ALTER TABLE "reception_evidence" ADD CONSTRAINT "reception_evidence_shop_id_fkey" FOREIGN KEY ("shop_id") REFERENCES "shops"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "reception_evidence" ADD CONSTRAINT "reception_evidence_shop_id_reception_id_fkey" FOREIGN KEY ("shop_id", "reception_id") REFERENCES "receptions"("shop_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "reception_evidence" ENABLE ROW LEVEL SECURITY;
