-- AlterTable: a strict order for records written in one transaction.
ALTER TABLE "membership_events" ADD COLUMN "seq" SERIAL NOT NULL;

-- DropIndex
DROP INDEX "membership_events_shop_id_created_at_idx";

-- CreateIndex
CREATE UNIQUE INDEX "membership_events_seq_key" ON "membership_events"("seq");

-- CreateIndex
CREATE INDEX "membership_events_shop_id_seq_idx" ON "membership_events"("shop_id", "seq");
