-- F2-G3's contract (docs/f2.md): each model's types say what it is; F2-B's families go, code first (docs/deploy.md §5.1).
ALTER TABLE "vehicle_makes" DROP CONSTRAINT "vehicle_makes_kind", DROP COLUMN "cars", DROP COLUMN "motorcycles";
ALTER TABLE "vehicle_models" DROP COLUMN "kind";
DROP TYPE "vehicle_kind";
