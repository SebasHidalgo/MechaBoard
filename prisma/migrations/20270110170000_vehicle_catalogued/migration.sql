-- F2-M: a vehicle's line when the catalog takes what its shop typed (docs/f2.md, "Vehicles saved with «Otra» or «Otro»"): the make and model it had and the ones it has, on that line alone.
ALTER TABLE "customer_events" ADD COLUMN "was" TEXT,
  ADD COLUMN "becomes" TEXT,
  ADD CONSTRAINT "customer_events_catalogued" CHECK (
    ("action" = 'vehicle.catalogued') = ("was" IS NOT NULL) AND ("was" IS NULL) = ("becomes" IS NULL));
