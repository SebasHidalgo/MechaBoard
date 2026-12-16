-- F2-G3: each catalog model's types (docs/f2.md, "The catalog"); the deploy loads them from prisma/catalog/catalog.json.
CREATE TABLE "vehicle_model_types" (
    "model_id" TEXT NOT NULL,
    "type" "vehicle_type" NOT NULL,

    CONSTRAINT "vehicle_model_types_pkey" PRIMARY KEY ("model_id","type")
);

CREATE INDEX "vehicle_model_types_type_model_id_idx" ON "vehicle_model_types"("type", "model_id");

ALTER TABLE "vehicle_model_types" ADD CONSTRAINT "vehicle_model_types_model_id_fkey" FOREIGN KEY ("model_id") REFERENCES "vehicle_models"("id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- Until the dataset is loaded, each model has every type of the family it was sorted in.
INSERT INTO "vehicle_model_types" ("model_id", "type")
SELECT m."id", t."type"
FROM "vehicle_models" m
JOIN (VALUES
  ('car'::"vehicle_kind", 'automobile'::"vehicle_type"),
  ('pickup_suv', 'suv'), ('pickup_suv', 'pickup'),
  ('truck', 'van'), ('truck', 'light_truck'), ('truck', 'heavy_truck'), ('truck', 'tractor_unit'),
  ('truck', 'microbus'), ('truck', 'midibus'), ('truck', 'bus'),
  ('motorcycle', 'motorcycle'), ('motorcycle', 'moped'), ('motorcycle', 'quad'),
  ('other', 'other')
) AS t ("kind", "type") ON t."kind" = m."kind";

-- The dataset loaded last: its version keys the app's cached lists.
CREATE TABLE "vehicle_catalog_state" (
    "id" BOOLEAN NOT NULL DEFAULT true,
    "version" TEXT NOT NULL,
    "loaded_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),

    CONSTRAINT "vehicle_catalog_state_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "vehicle_catalog_state_one" CHECK ("id")
);

INSERT INTO "vehicle_catalog_state" ("version") VALUES ('f2-e');

-- Each miss names the type it was typed for; earlier ones have none.
ALTER TABLE "vehicle_catalog_misses" ADD COLUMN "type" "vehicle_type";
