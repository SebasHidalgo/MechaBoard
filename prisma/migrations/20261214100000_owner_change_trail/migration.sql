-- An owner change's line on each owner's trail names the other one (vehicles_log, docs/f2.md, F2-E): an id, never a name.
ALTER TABLE "customer_events" ADD COLUMN "other_customer_id" UUID;

CREATE INDEX "customer_events_shop_id_other_customer_id_idx" ON "customer_events"("shop_id", "other_customer_id");

ALTER TABLE "customer_events" ADD CONSTRAINT "customer_events_shop_id_other_customer_id_fkey" FOREIGN KEY ("shop_id", "other_customer_id") REFERENCES "customers"("shop_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;
