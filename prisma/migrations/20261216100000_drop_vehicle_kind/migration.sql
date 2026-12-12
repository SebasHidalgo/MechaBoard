-- F2-E2's contract (docs/f2.md): the type alone says what a vehicle is; vehicle_kind stays for the catalog's models.
ALTER TABLE "vehicles" DROP COLUMN "kind";
