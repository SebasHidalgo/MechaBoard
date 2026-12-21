-- F2-J2 (docs/f2.md): «Este fijo tiene WhatsApp» is a landline's own mark, apart from has_whatsapp (WhatsApp offered); a mobile holds none.
ALTER TABLE "customers" ADD COLUMN "landline_whatsapp" BOOLEAN NOT NULL DEFAULT false;

-- Rows already there, with the triggers off: a landline's WhatsApp is its mark, as written until now; no date moves and the trail records nothing.
ALTER TABLE "customers" DISABLE TRIGGER USER;
UPDATE "customers" SET "landline_whatsapp" = true WHERE "phone_line" = 'landline' AND "has_whatsapp";
ALTER TABLE "customers" ENABLE TRIGGER USER;

-- The mark only on a landline, and a landline's WhatsApp only with it; customers_whatsapp_line holds every other line's.
ALTER TABLE "customers" ADD CONSTRAINT "customers_landline_whatsapp"
  CHECK ("landline_whatsapp" = ("phone_line" IS NOT DISTINCT FROM 'landline' AND "has_whatsapp"));
