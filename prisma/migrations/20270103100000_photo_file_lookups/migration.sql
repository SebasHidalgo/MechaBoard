-- One photo names a file (F2-J): the erasure's and the daily sweep's lookup of a file by its name goes through these.
DO $$
DECLARE
  twice integer;
BEGIN
  SELECT count(*) INTO twice FROM (
    SELECT "path" FROM "reception_photos" GROUP BY "path" HAVING count(*) > 1
    UNION ALL
    SELECT "thumb_path" FROM "reception_photos" GROUP BY "thumb_path" HAVING count(*) > 1) AS t;
  IF twice > 0 THEN
    RAISE EXCEPTION 'photo_file_lookups: % file name(s) are named by more than one photo; find them with select path from reception_photos group by path having count(*) > 1 (and the same for thumb_path). Nothing was applied.', twice;
  END IF;
END
$$;
CREATE UNIQUE INDEX "reception_photos_path_key" ON "reception_photos"("path");
CREATE UNIQUE INDEX "reception_photos_thumb_path_key" ON "reception_photos"("thumb_path");
