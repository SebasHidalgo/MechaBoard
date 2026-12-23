-- A customer's row deleted keeps the other owner's lines, without the name (docs/f2.md, R9, F2-E2): only that column is emptied, never the shop's.
ALTER TABLE "customer_events" DROP CONSTRAINT "customer_events_shop_id_other_customer_id_fkey";
ALTER TABLE "customer_events" ADD CONSTRAINT "customer_events_shop_id_other_customer_id_fkey"
  FOREIGN KEY ("shop_id", "other_customer_id") REFERENCES "customers"("shop_id", "id")
  ON DELETE SET NULL ("other_customer_id") ON UPDATE NO ACTION;
