-- F2-I: step 7's photos (docs/f2.md, R9): a row per photo, files in Storage's private bucket, and the files' deletion queue.
CREATE TYPE "photo_slot" AS ENUM ('front', 'back', 'left', 'right', 'dashboard', 'damage', 'extra');

ALTER TABLE "receptions" ADD COLUMN "photos_none_reason" TEXT;
-- An erased customer's reception keeps that reason with its other words (R16).
ALTER TABLE "reception_evidence" ADD COLUMN "photos_none_reason" TEXT;

ALTER TABLE "receptions" ADD CONSTRAINT "receptions_photos_none_reason" CHECK (
  "photos_none_reason" IS NULL OR (char_length("photos_none_reason") BETWEEN 1 AND 300 AND "photos_none_reason" = btrim("photos_none_reason", E' \t\r\n')));

CREATE TABLE "reception_photos" (
    "shop_id" UUID NOT NULL,
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "reception_id" UUID NOT NULL,
    "slot" "photo_slot" NOT NULL,
    "zone" TEXT,
    "caption" TEXT,
    "path" TEXT NOT NULL,
    "thumb_path" TEXT NOT NULL,
    "bytes" INTEGER NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "seen" BOOLEAN NOT NULL DEFAULT false,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),

    CONSTRAINT "reception_photos_pkey" PRIMARY KEY ("shop_id", "id"),
    CONSTRAINT "reception_photos_zone" CHECK (("slot" = 'damage') = ("zone" IS NOT NULL)),
    CONSTRAINT "reception_photos_caption" CHECK (
      "caption" IS NULL OR ("slot" = 'extra' AND char_length("caption") BETWEEN 1 AND 120 AND "caption" = btrim("caption", E' \t\r\n'))),
    CONSTRAINT "reception_photos_path" CHECK (
      "path" = "shop_id"::text || '/' || "reception_id"::text || '/' || "id"::text || '.jpg'
      AND "thumb_path" = "shop_id"::text || '/' || "reception_id"::text || '/' || "id"::text || '-t.jpg'),
    CONSTRAINT "reception_photos_size" CHECK (
      "bytes" BETWEEN 1 AND 2097152 AND "width" BETWEEN 1 AND 4096 AND "height" BETWEEN 1 AND 4096)
);

-- One photo per guided slot and per marked damage.
CREATE UNIQUE INDEX "reception_photos_slot_key" ON "reception_photos"("shop_id", "reception_id", "slot")
  WHERE "slot" IN ('front', 'back', 'left', 'right', 'dashboard');
CREATE UNIQUE INDEX "reception_photos_zone_key" ON "reception_photos"("shop_id", "reception_id", "zone")
  WHERE "slot" = 'damage';
CREATE INDEX "reception_photos_shop_id_reception_id_idx" ON "reception_photos"("shop_id", "reception_id");

ALTER TABLE "reception_photos" ADD CONSTRAINT "reception_photos_shop_id_fkey" FOREIGN KEY ("shop_id") REFERENCES "shops"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "reception_photos" ADD CONSTRAINT "reception_photos_shop_id_reception_id_fkey" FOREIGN KEY ("shop_id", "reception_id") REFERENCES "receptions"("shop_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

ALTER TABLE "reception_photos" ENABLE ROW LEVEL SECURITY;

-- A file whose row went, waiting for Storage's API: no statement deletes a Storage object.
CREATE TABLE "photo_deletions" (
    "path" TEXT NOT NULL,
    "queued_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),

    CONSTRAINT "photo_deletions_pkey" PRIMARY KEY ("path")
);

CREATE INDEX "photo_deletions_queued_at_idx" ON "photo_deletions"("queued_at");

ALTER TABLE "photo_deletions" ENABLE ROW LEVEL SECURITY;

-- A conflict's copy takes step 7's two values too.
ALTER TABLE "reception_conflicts" DROP CONSTRAINT "reception_conflicts_step";
ALTER TABLE "reception_conflicts" ADD CONSTRAINT "reception_conflicts_step" CHECK ("step" BETWEEN 2 AND 7);
ALTER TABLE "reception_conflicts" DROP CONSTRAINT "reception_conflicts_typed";
ALTER TABLE "reception_conflicts" ADD CONSTRAINT "reception_conflicts_typed" CHECK (
  jsonb_typeof("typed") = 'object'
  AND "typed" - ARRAY['broughtByName', 'broughtByPhone', 'reported', 'odometer', 'odometerUnreadable', 'fuel', 'fuelUnreadable', 'damages', 'belongings', 'belongingsNote', 'photosNone', 'photosNoneReason'] = '{}'::jsonb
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
  AND jsonb_typeof(coalesce("typed" -> 'photosNone', '""')) = 'string'
  AND jsonb_typeof(coalesce("typed" -> 'photosNoneReason', '""')) = 'string'
  AND char_length(coalesce("typed" ->> 'broughtByName', '')) <= 120
  AND char_length(coalesce("typed" ->> 'broughtByPhone', '')) <= 40
  AND char_length(coalesce("typed" ->> 'reported', '')) <= 2000
  AND char_length(coalesce("typed" ->> 'odometer', '')) <= 20
  AND char_length(coalesce("typed" ->> 'odometerUnreadable', '')) <= 1
  AND char_length(coalesce("typed" ->> 'fuel', '')) <= 1
  AND char_length(coalesce("typed" ->> 'fuelUnreadable', '')) <= 1
  AND char_length(coalesce("typed" ->> 'damages', '')) <= 12000
  AND char_length(coalesce("typed" ->> 'belongings', '')) <= 2000
  AND char_length(coalesce("typed" ->> 'belongingsNote', '')) <= 300
  AND char_length(coalesce("typed" ->> 'photosNone', '')) <= 1
  AND char_length(coalesce("typed" ->> 'photosNoneReason', '')) <= 300);
