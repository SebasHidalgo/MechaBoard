-- Each send names its own files (F2-I, R9): one repeated while the first is on its way never touches the first one's; the shop and reception stay pinned.
ALTER TABLE "reception_photos" DROP CONSTRAINT "reception_photos_path";
ALTER TABLE "reception_photos" ADD CONSTRAINT "reception_photos_path" CHECK (
  "path" ~ ('^' || "shop_id"::text || '/' || "reception_id"::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$')
  AND "thumb_path" = left("path", -4) || '-t.jpg');
