-- F2-M: the answer that moved a vehicle to the catalog, on that line alone: each answer moves it once (docs/f2.md, "Vehicles saved with «Otra» or «Otro»").
ALTER TABLE "customer_events" ADD COLUMN "decision_id" UUID,
  ADD CONSTRAINT "customer_events_decision_id_fkey" FOREIGN KEY ("decision_id") REFERENCES "vehicle_catalog_decisions"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "customer_events_decided" CHECK (("action" = 'vehicle.catalogued') = ("decision_id" IS NOT NULL));
