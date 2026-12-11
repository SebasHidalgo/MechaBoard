-- F2-E2 (docs/f2.md): what a vehicle is, by category. The old kind stays, kept in step by vehicles_guard, until a follow-up drops it (docs/deploy.md §5.1).
CREATE TYPE "vehicle_type" AS ENUM ('automobile', 'suv', 'pickup', 'motorcycle', 'van', 'light_truck', 'heavy_truck', 'tractor_unit', 'microbus', 'midibus', 'bus', 'moped', 'quad', 'special_equipment', 'other');
ALTER TABLE "vehicles" ADD COLUMN "type" "vehicle_type";

-- Rows already there, with the triggers off: no date moves and the trail records nothing anyone did. A CL plate is carga liviana, a C plate carga pesada.
ALTER TABLE "vehicles" DISABLE TRIGGER USER;
UPDATE "vehicles" SET "type" = (CASE "kind"
    WHEN 'car' THEN 'automobile'
    WHEN 'pickup_suv' THEN CASE WHEN NOT "no_plate" AND "plate" ~ '^CL[0-9]' THEN 'pickup' ELSE 'suv' END
    WHEN 'truck' THEN CASE WHEN NOT "no_plate" AND "plate" ~ '^C[0-9]' THEN 'heavy_truck' ELSE 'light_truck' END
    WHEN 'motorcycle' THEN 'motorcycle'
    ELSE 'other' END)::"vehicle_type";
ALTER TABLE "vehicles" ENABLE TRIGGER USER;

ALTER TABLE "vehicles" ALTER COLUMN "type" SET NOT NULL;
