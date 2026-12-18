-- One folder per send (F2-I2): <send>/photo.jpg and <send>/thumb.jpg; a photo sent before keeps its flat names.
ALTER TABLE "reception_photos" DROP CONSTRAINT "reception_photos_path";
ALTER TABLE "reception_photos" ADD CONSTRAINT "reception_photos_path" CHECK (
  ("path" ~ ('^' || "shop_id"::text || '/' || "reception_id"::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/photo\.jpg$')
   AND "thumb_path" = left("path", -9) || 'thumb.jpg')
  OR ("path" ~ ('^' || "shop_id"::text || '/' || "reception_id"::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$')
   AND "thumb_path" = left("path", -4) || '-t.jpg'));

-- Who took a photo out (F2-I2): their own session deletes its files at once.
ALTER TABLE "photo_deletions" ADD COLUMN "queued_by" UUID;
CREATE INDEX "photo_deletions_queued_by_idx" ON "photo_deletions"("queued_by");

-- An erased customer's corrections keep their words with the evidence (F2-I2, R16).
ALTER TABLE "reception_evidence" ADD COLUMN "corrections" JSONB NOT NULL DEFAULT '[]';
