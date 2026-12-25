-- F2-L: what the loaded dataset holds of Administración's answers, the last of them and the names it joined to another (docs/f2.md, "The catalog's decisions").
ALTER TABLE "vehicle_catalog_state" ADD COLUMN "decided" UUID,
  ADD COLUMN "merges" JSONB NOT NULL DEFAULT '{}';
