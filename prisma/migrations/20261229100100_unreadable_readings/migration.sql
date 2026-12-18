-- F2-H3: step 4 says the mileage could not be read, or the fuel seen (docs/f2.md, R8); each excludes its own reading.
ALTER TABLE "receptions"
  ADD COLUMN "odometer_unreadable" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "fuel_unreadable" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "receptions" ADD CONSTRAINT "receptions_odometer_unreadable" CHECK (NOT "odometer_unreadable" OR "odometer_km" IS NULL);
ALTER TABLE "receptions" ADD CONSTRAINT "receptions_fuel_unreadable" CHECK (NOT "fuel_unreadable" OR "fuel" IS NULL);

-- A conflict's copy keeps the two checkboxes as typed ("1" when marked).
ALTER TABLE "reception_conflicts" DROP CONSTRAINT "reception_conflicts_typed";
ALTER TABLE "reception_conflicts" ADD CONSTRAINT "reception_conflicts_typed" CHECK (
  jsonb_typeof("typed") = 'object'
  AND "typed" - ARRAY['broughtByName', 'broughtByPhone', 'reported', 'odometer', 'odometerUnreadable', 'fuel', 'fuelUnreadable', 'damages', 'belongings', 'belongingsNote'] = '{}'::jsonb
  AND jsonb_typeof(coalesce("typed" -> 'broughtByName', '""')) = 'string'
  AND jsonb_typeof(coalesce("typed" -> 'broughtByPhone', '""')) = 'string'
  AND jsonb_typeof(coalesce("typed" -> 'reported', '""')) = 'string'
  AND jsonb_typeof(coalesce("typed" -> 'odometer', '""')) = 'string'
  AND jsonb_typeof(coalesce("typed" -> 'odometerUnreadable', '""')) = 'string'
  AND jsonb_typeof(coalesce("typed" -> 'fuel', '""')) = 'string'
  AND jsonb_typeof(coalesce("typed" -> 'fuelUnreadable', '""')) = 'string'
  AND jsonb_typeof(coalesce("typed" -> 'damages', '""')) = 'string'
  AND jsonb_typeof(coalesce("typed" -> 'belongings', '""')) = 'string'
  AND jsonb_typeof(coalesce("typed" -> 'belongingsNote', '""')) = 'string'
  AND char_length(coalesce("typed" ->> 'broughtByName', '')) <= 120
  AND char_length(coalesce("typed" ->> 'broughtByPhone', '')) <= 40
  AND char_length(coalesce("typed" ->> 'reported', '')) <= 2000
  AND char_length(coalesce("typed" ->> 'odometer', '')) <= 20
  AND char_length(coalesce("typed" ->> 'odometerUnreadable', '')) <= 1
  AND char_length(coalesce("typed" ->> 'fuel', '')) <= 1
  AND char_length(coalesce("typed" ->> 'fuelUnreadable', '')) <= 1
  AND char_length(coalesce("typed" ->> 'damages', '')) <= 12000
  AND char_length(coalesce("typed" ->> 'belongings', '')) <= 2000
  AND char_length(coalesce("typed" ->> 'belongingsNote', '')) <= 300);
