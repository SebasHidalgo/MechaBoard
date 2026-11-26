-- Canton and phone, asked when a shop is created. Existing rows (sample seed only) get '' once,
-- then the default is dropped so every new shop must provide both.
ALTER TABLE "shops" ADD COLUMN "canton" TEXT NOT NULL DEFAULT '',
ADD COLUMN "phone" TEXT NOT NULL DEFAULT '';
ALTER TABLE "shops" ALTER COLUMN "canton" DROP DEFAULT,
ALTER COLUMN "phone" DROP DEFAULT;
