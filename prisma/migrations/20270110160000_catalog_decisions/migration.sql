-- F2-L: the platform's admin decides what the shops typed as «Otra»/«Otro» and the names no second source confirms (docs/f2.md, "The catalog").
ALTER TABLE "vehicle_models" ADD COLUMN "unconfirmed" BOOLEAN NOT NULL DEFAULT false;

CREATE TYPE "catalog_answer" AS ENUM ('added', 'matched', 'set_aside', 'right', 'corrected', 'removed', 'undone');

-- Append only: the newest row of a group typed (`entry`) or of a name (`model_id` alone) is its answer, and all of them its trail.
CREATE TABLE "vehicle_catalog_decisions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "seq" SERIAL NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
    "actor_id" UUID,
    "answer" "catalog_answer" NOT NULL,
    "entry" UUID,
    "type" "vehicle_type",
    "was" TEXT NOT NULL,
    "make_id" TEXT,
    "make_name" TEXT,
    "model_id" TEXT,
    "model_name" TEXT,
    "offered" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "vehicle_catalog_decisions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "vehicle_catalog_decisions_subject" CHECK (
      CASE WHEN "entry" IS NULL THEN "model_id" IS NOT NULL AND "answer" IN ('right', 'corrected', 'removed', 'undone')
           ELSE "answer" IN ('added', 'matched', 'set_aside', 'undone') END)
);
CREATE UNIQUE INDEX "vehicle_catalog_decisions_seq_key" ON "vehicle_catalog_decisions"("seq");
CREATE INDEX "vehicle_catalog_decisions_entry_seq_idx" ON "vehicle_catalog_decisions"("entry", "seq");
CREATE INDEX "vehicle_catalog_decisions_model_id_seq_idx" ON "vehicle_catalog_decisions"("model_id", "seq");
ALTER TABLE "vehicle_catalog_decisions" ENABLE ROW LEVEL SECURITY;
