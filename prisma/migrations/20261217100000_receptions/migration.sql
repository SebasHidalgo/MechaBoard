-- F2-F: receptions, drafts first, and each shop's reception counter (docs/f2.md, "The data model"); dates, the owner rule, the number and the trail are the bootstrap's (section 18).
CREATE TYPE "reception_status" AS ENUM ('draft', 'received', 'voided');

CREATE TABLE "receptions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "shop_id" UUID NOT NULL,
    "number" INTEGER,
    "status" "reception_status" NOT NULL DEFAULT 'draft',
    "step" SMALLINT NOT NULL DEFAULT 1,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "vehicle_id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "brought_by_name" TEXT,
    "brought_by_phone" TEXT,
    "reported" TEXT,
    "odometer_km" INTEGER,
    "fuel" SMALLINT,
    "received_at" TIMESTAMPTZ(6),
    "plate_snapshot" TEXT,
    "customer_snapshot" JSONB,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),

    CONSTRAINT "receptions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "receptions_step" CHECK ("step" BETWEEN 1 AND 8),
    CONSTRAINT "receptions_revision" CHECK ("revision" > 0),
    -- A number, a date and the plate's copy once received (R18); a draft has none of them.
    CONSTRAINT "receptions_number" CHECK (("status" = 'draft') = ("number" IS NULL) AND ("number" IS NULL OR "number" > 0)),
    CONSTRAINT "receptions_received_at" CHECK (("status" = 'draft') = ("received_at" IS NULL)),
    CONSTRAINT "receptions_plate_snapshot"
      CHECK (("status" = 'draft') = ("plate_snapshot" IS NULL) AND ("plate_snapshot" IS NULL OR char_length("plate_snapshot") BETWEEN 1 AND 20)),
    CONSTRAINT "receptions_customer_snapshot" CHECK ("customer_snapshot" IS NULL OR jsonb_typeof("customer_snapshot") = 'object'),
    CONSTRAINT "receptions_brought_by_name"
      CHECK ("brought_by_name" IS NULL OR (char_length("brought_by_name") BETWEEN 1 AND 120 AND "brought_by_name" = btrim("brought_by_name", E' \t\r\n'))),
    CONSTRAINT "receptions_brought_by_phone"
      CHECK ("brought_by_phone" IS NULL OR ("brought_by_name" IS NOT NULL AND "brought_by_phone" ~ '^\+[1-9][0-9]{7,14}$'
        AND ("brought_by_phone" !~ '^\+506' OR "brought_by_phone" ~ '^\+506[2-8][0-9]{7}$'))),
    CONSTRAINT "receptions_reported"
      CHECK ("reported" IS NULL OR (char_length("reported") BETWEEN 1 AND 2000 AND "reported" = btrim("reported", E' \t\r\n'))),
    CONSTRAINT "receptions_odometer" CHECK ("odometer_km" IS NULL OR "odometer_km" BETWEEN 0 AND 2000000),
    CONSTRAINT "receptions_fuel" CHECK ("fuel" IS NULL OR "fuel" BETWEEN 0 AND 4)
);

CREATE UNIQUE INDEX "receptions_shop_id_id_key" ON "receptions"("shop_id", "id");
CREATE UNIQUE INDEX "receptions_shop_id_number_key" ON "receptions"("shop_id", "number");
-- One reception in progress per vehicle (amendment 6): a second person resumes it.
CREATE UNIQUE INDEX "receptions_one_draft_key" ON "receptions"("shop_id", "vehicle_id") WHERE "status" = 'draft';
CREATE INDEX "receptions_shop_id_vehicle_id_received_at_idx" ON "receptions"("shop_id", "vehicle_id", "received_at");
CREATE INDEX "receptions_shop_id_customer_id_idx" ON "receptions"("shop_id", "customer_id");
CREATE INDEX "receptions_drafts_idx" ON "receptions"("shop_id", "updated_at") WHERE "status" = 'draft';
CREATE INDEX "receptions_stale_drafts_idx" ON "receptions"("updated_at") WHERE "status" = 'draft';

-- Each shop's next reception number (R18), written only by app.next_reception_number.
CREATE TABLE "shop_counters" (
    "shop_id" UUID NOT NULL,
    "next_reception" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "shop_counters_pkey" PRIMARY KEY ("shop_id"),
    CONSTRAINT "shop_counters_next_reception" CHECK ("next_reception" > 0)
);

ALTER TABLE "receptions" ADD CONSTRAINT "receptions_shop_id_fkey" FOREIGN KEY ("shop_id") REFERENCES "shops"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "receptions" ADD CONSTRAINT "receptions_shop_id_vehicle_id_fkey" FOREIGN KEY ("shop_id", "vehicle_id") REFERENCES "vehicles"("shop_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "receptions" ADD CONSTRAINT "receptions_shop_id_customer_id_fkey" FOREIGN KEY ("shop_id", "customer_id") REFERENCES "customers"("shop_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "shop_counters" ADD CONSTRAINT "shop_counters_shop_id_fkey" FOREIGN KEY ("shop_id") REFERENCES "shops"("id") ON DELETE CASCADE ON UPDATE CASCADE;
