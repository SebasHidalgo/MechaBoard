-- F2-H3: a customer's and a vehicle's histories keep only their own lines; the staff's reception actions go to the shop's record (Equipo's Historial).
ALTER TABLE "membership_events"
  ADD COLUMN "vehicle_id" UUID,
  ADD COLUMN "reception_id" UUID;

CREATE INDEX "membership_events_shop_id_vehicle_id_idx" ON "membership_events"("shop_id", "vehicle_id");
CREATE INDEX "membership_events_shop_id_reception_id_idx" ON "membership_events"("shop_id", "reception_id");

ALTER TABLE "membership_events" ADD CONSTRAINT "membership_events_shop_id_vehicle_id_fkey" FOREIGN KEY ("shop_id", "vehicle_id") REFERENCES "vehicles"("shop_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "membership_events" ADD CONSTRAINT "membership_events_shop_id_reception_id_fkey" FOREIGN KEY ("shop_id", "reception_id") REFERENCES "receptions"("shop_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- The lines already written leave the histories; production holds only test data, so none is copied (docs/f2.md, F2-H3).
DELETE FROM "customer_events"
WHERE "action" IN ('reception.started', 'reception.replaced', 'reception.corrected', 'reception.voided',
                   'reception.discarded', 'reception.erased', 'reception.expired');
