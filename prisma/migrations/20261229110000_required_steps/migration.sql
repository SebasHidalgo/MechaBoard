-- F2-H3: steps 3, 4 and 6 are required from now on (R8): a draft that passed one without its answer opens on it again. Triggers off: no date moves.
ALTER TABLE "receptions" DISABLE TRIGGER USER;
UPDATE "receptions" SET "step" = CASE
    WHEN "reported" IS NULL THEN 2
    WHEN ("odometer_km" IS NULL AND NOT "odometer_unreadable") OR ("fuel" IS NULL AND NOT "fuel_unreadable") THEN 3
    ELSE 5
  END
WHERE "status" = 'draft'
  AND (("step" >= 3 AND "reported" IS NULL)
    OR ("step" >= 4 AND (("odometer_km" IS NULL AND NOT "odometer_unreadable") OR ("fuel" IS NULL AND NOT "fuel_unreadable")))
    OR ("step" >= 6 AND "belongings" IS NULL));
ALTER TABLE "receptions" ENABLE TRIGGER USER;
