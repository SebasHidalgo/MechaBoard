-- F2-B: customers, their vehicles, the owners' history, the trail, and the global make and model catalog (docs/f2.md, "The data model").
-- Normalizing, dates, the trail and the role rules are the bootstrap's triggers (prisma/sql/bootstrap.sql, section 16).

CREATE TYPE "customer_kind" AS ENUM ('person', 'company');
CREATE TYPE "id_type" AS ENUM ('cedula_fisica', 'cedula_juridica', 'dimex', 'nite', 'passport');
CREATE TYPE "vehicle_kind" AS ENUM ('car', 'pickup_suv', 'motorcycle', 'truck', 'other');
CREATE TYPE "vehicle_fuel" AS ENUM ('gasoline', 'diesel', 'hybrid', 'electric', 'lpg');
CREATE TYPE "vehicle_color" AS ENUM ('white', 'black', 'gray', 'silver', 'red', 'blue', 'green', 'beige', 'brown', 'yellow', 'orange', 'other');

-- An erased customer keeps its row, so its vehicles and receptions keep their history, with no personal data left.
CREATE TABLE "customers" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "shop_id" UUID NOT NULL,
    "kind" "customer_kind" NOT NULL DEFAULT 'person',
    "name" TEXT,
    "phone" TEXT,
    "has_whatsapp" BOOLEAN NOT NULL DEFAULT false,
    "email" TEXT,
    "id_type" "id_type",
    "id_number" TEXT,
    "contact_name" TEXT,
    "contact_phone" TEXT,
    "notes" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
    "erased_at" TIMESTAMPTZ(6),

    CONSTRAINT "customers_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "customers_name"
      CHECK ("name" IS NULL OR (char_length("name") BETWEEN 1 AND 120 AND "name" = btrim("name", E' \t\r\n'))),
    CONSTRAINT "customers_phone"
      CHECK ("phone" IS NULL OR ("phone" ~ '^\+[1-9][0-9]{7,14}$' AND ("phone" !~ '^\+506' OR "phone" ~ '^\+506[2-8][0-9]{7}$'))),
    CONSTRAINT "customers_email"
      CHECK ("email" IS NULL OR (char_length("email") <= 254 AND "email" ~ '^[^@[:space:]]+@[^@[:space:]]+$' AND "email" = lower("email"))),
    CONSTRAINT "customers_id_pair" CHECK (("id_type" IS NULL) = ("id_number" IS NULL)),
    CONSTRAINT "customers_id_number" CHECK ("id_number" IS NULL OR CASE "id_type"
      WHEN 'cedula_fisica' THEN "id_number" ~ '^[1-9][0-9]{8}$'
      WHEN 'cedula_juridica' THEN "id_number" ~ '^[1-9][0-9]{9}$'
      WHEN 'dimex' THEN "id_number" ~ '^[1-9][0-9]{10,11}$'
      WHEN 'nite' THEN "id_number" ~ '^[1-9][0-9]{9}$'
      WHEN 'passport' THEN "id_number" ~ '^[A-Z0-9]{3,20}$'
    END),
    -- A company is known by its cédula jurídica, and only a company has one (R3).
    CONSTRAINT "customers_company_id"
      CHECK ("erased_at" IS NOT NULL OR ("kind" = 'company') = coalesce("id_type" = 'cedula_juridica', false)),
    CONSTRAINT "customers_contact"
      CHECK (("kind" = 'company' OR ("contact_name" IS NULL AND "contact_phone" IS NULL))
        AND ("contact_name" IS NULL OR (char_length("contact_name") BETWEEN 1 AND 120 AND "contact_name" = btrim("contact_name", E' \t\r\n')))),
    CONSTRAINT "customers_contact_phone"
      CHECK ("contact_phone" IS NULL OR ("contact_phone" ~ '^\+[1-9][0-9]{7,14}$' AND ("contact_phone" !~ '^\+506' OR "contact_phone" ~ '^\+506[2-8][0-9]{7}$'))),
    CONSTRAINT "customers_notes"
      CHECK ("notes" IS NULL OR (char_length("notes") BETWEEN 1 AND 500 AND btrim("notes", E' \t\r\n') <> '')),
    -- A name and a phone while the customer exists; nothing personal once erased (amendment 3).
    CONSTRAINT "customers_erased" CHECK (CASE WHEN "erased_at" IS NULL THEN "name" IS NOT NULL AND "phone" IS NOT NULL
      ELSE "name" IS NULL AND "phone" IS NULL AND NOT "has_whatsapp" AND "email" IS NULL AND "id_type" IS NULL
        AND "id_number" IS NULL AND "contact_name" IS NULL AND "contact_phone" IS NULL AND "notes" IS NULL END)
);

CREATE UNIQUE INDEX "customers_shop_id_id_key" ON "customers"("shop_id", "id");
CREATE UNIQUE INDEX "customers_shop_id_phone_key" ON "customers"("shop_id", "phone");
CREATE UNIQUE INDEX "customers_shop_id_id_type_id_number_key" ON "customers"("shop_id", "id_type", "id_number");

-- The global catalog: written only by migrations, read by every member (amendment 9).
CREATE TABLE "vehicle_makes" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "cars" BOOLEAN NOT NULL DEFAULT false,
    "motorcycles" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "vehicle_makes_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "vehicle_makes_id" CHECK ("id" ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND char_length("id") <= 60),
    CONSTRAINT "vehicle_makes_name" CHECK (char_length("name") BETWEEN 1 AND 60 AND "name" = btrim("name", E' \t\r\n')),
    CONSTRAINT "vehicle_makes_kind" CHECK ("cars" OR "motorcycles")
);

CREATE UNIQUE INDEX "vehicle_makes_name_key" ON "vehicle_makes"("name");

CREATE TABLE "vehicle_models" (
    "id" TEXT NOT NULL,
    "make_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" "vehicle_kind",

    CONSTRAINT "vehicle_models_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "vehicle_models_id" CHECK ("id" ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND char_length("id") <= 120),
    CONSTRAINT "vehicle_models_name" CHECK (char_length("name") BETWEEN 1 AND 60 AND "name" = btrim("name", E' \t\r\n'))
);

CREATE UNIQUE INDEX "vehicle_models_make_id_id_key" ON "vehicle_models"("make_id", "id");
CREATE UNIQUE INDEX "vehicle_models_make_id_name_key" ON "vehicle_models"("make_id", "name");

CREATE TABLE "vehicles" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "shop_id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "plate" TEXT NOT NULL,
    "no_plate" BOOLEAN NOT NULL DEFAULT false,
    "kind" "vehicle_kind" NOT NULL DEFAULT 'car',
    "make_id" TEXT,
    "make_other" TEXT,
    "model_id" TEXT,
    "model_other" TEXT,
    "year" SMALLINT,
    "color" "vehicle_color",
    "vin" TEXT,
    "fuel" "vehicle_fuel",
    "engine" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),

    CONSTRAINT "vehicles_pkey" PRIMARY KEY ("id"),
    -- Tolerant (R5): letters, Ñ and digits, at least one digit; a free identifier when the vehicle has no plate.
    CONSTRAINT "vehicles_plate" CHECK (CASE WHEN "no_plate" THEN "plate" ~ '^[A-ZÑ0-9]{1,20}$'
      ELSE "plate" ~ '^[A-ZÑ0-9]{1,10}$' AND "plate" ~ '[0-9]' END),
    -- Next year at most is vehicles_guard's, by the database's clock.
    CONSTRAINT "vehicles_year" CHECK ("year" IS NULL OR "year" >= 1950),
    CONSTRAINT "vehicles_vin" CHECK ("vin" IS NULL OR "vin" ~ '^[A-HJ-NPR-Z0-9]{17}$'),
    CONSTRAINT "vehicles_engine"
      CHECK ("engine" IS NULL OR (char_length("engine") BETWEEN 1 AND 40 AND "engine" = btrim("engine", E' \t\r\n'))),
    CONSTRAINT "vehicles_make" CHECK (("make_id" IS NULL OR "make_other" IS NULL)
      AND ("make_other" IS NULL OR (char_length("make_other") BETWEEN 1 AND 60 AND "make_other" = btrim("make_other", E' \t\r\n')))),
    -- A model belongs to a make; a composite key with a null part checks nothing, so this does.
    CONSTRAINT "vehicles_model" CHECK (("model_id" IS NULL OR ("make_id" IS NOT NULL AND "model_other" IS NULL))
      AND ("model_other" IS NULL OR (("make_id" IS NOT NULL OR "make_other" IS NOT NULL)
        AND char_length("model_other") BETWEEN 1 AND 60 AND "model_other" = btrim("model_other", E' \t\r\n'))))
);

CREATE UNIQUE INDEX "vehicles_shop_id_id_key" ON "vehicles"("shop_id", "id");
CREATE UNIQUE INDEX "vehicles_shop_id_no_plate_plate_key" ON "vehicles"("shop_id", "no_plate", "plate");
CREATE INDEX "vehicles_shop_id_customer_id_idx" ON "vehicles"("shop_id", "customer_id");

-- Who owned a vehicle and when (R7): written only by vehicles_log.
CREATE TABLE "vehicle_owners" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "shop_id" UUID NOT NULL,
    "vehicle_id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "from_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
    "to_at" TIMESTAMPTZ(6),

    CONSTRAINT "vehicle_owners_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "vehicle_owners_dates" CHECK ("to_at" IS NULL OR "to_at" >= "from_at")
);

CREATE UNIQUE INDEX "vehicle_owners_open_key" ON "vehicle_owners"("vehicle_id") WHERE "to_at" IS NULL;
CREATE INDEX "vehicle_owners_shop_id_vehicle_id_idx" ON "vehicle_owners"("shop_id", "vehicle_id");
CREATE INDEX "vehicle_owners_shop_id_customer_id_idx" ON "vehicle_owners"("shop_id", "customer_id");

-- The trail of customers and vehicles: written only by the triggers; ids and field names, never a value.
CREATE TABLE "customer_events" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "seq" SERIAL NOT NULL,
    "shop_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
    "actor_id" UUID,
    "action" TEXT NOT NULL,
    "customer_id" UUID,
    "vehicle_id" UUID,
    "detail" TEXT,

    CONSTRAINT "customer_events_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "customer_events_action" CHECK ("action" ~ '^(customer|vehicle|reception)\.[a-z_]+$'),
    CONSTRAINT "customer_events_detail" CHECK ("detail" IS NULL OR "detail" ~ '^[a-z_]+(,[a-z_]+)*$')
);

CREATE UNIQUE INDEX "customer_events_seq_key" ON "customer_events"("seq");
CREATE INDEX "customer_events_shop_id_seq_idx" ON "customer_events"("shop_id", "seq");
CREATE INDEX "customer_events_shop_id_customer_id_idx" ON "customer_events"("shop_id", "customer_id");
CREATE INDEX "customer_events_shop_id_vehicle_id_idx" ON "customer_events"("shop_id", "vehicle_id");

-- «Otra» and «Otro» as typed, for Guillermo to grow the catalog: no shop, no person, a count (amendment 9).
CREATE TABLE "vehicle_catalog_misses" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "key" TEXT NOT NULL,
    "make_id" TEXT,
    "make_other" TEXT,
    "model_other" TEXT,
    "seen" INTEGER NOT NULL DEFAULT 1,
    "first_seen_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
    "last_seen_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),

    CONSTRAINT "vehicle_catalog_misses_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "vehicle_catalog_misses_make" CHECK (("make_id" IS NULL) <> ("make_other" IS NULL)),
    CONSTRAINT "vehicle_catalog_misses_missing" CHECK ("make_other" IS NOT NULL OR "model_other" IS NOT NULL),
    CONSTRAINT "vehicle_catalog_misses_seen" CHECK ("seen" >= 1)
);

CREATE UNIQUE INDEX "vehicle_catalog_misses_key_key" ON "vehicle_catalog_misses"("key");

ALTER TABLE "customers" ADD CONSTRAINT "customers_shop_id_fkey" FOREIGN KEY ("shop_id") REFERENCES "shops"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "vehicle_models" ADD CONSTRAINT "vehicle_models_make_id_fkey" FOREIGN KEY ("make_id") REFERENCES "vehicle_makes"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "vehicles" ADD CONSTRAINT "vehicles_shop_id_fkey" FOREIGN KEY ("shop_id") REFERENCES "shops"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "vehicles" ADD CONSTRAINT "vehicles_shop_id_customer_id_fkey" FOREIGN KEY ("shop_id", "customer_id") REFERENCES "customers"("shop_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "vehicles" ADD CONSTRAINT "vehicles_make_id_fkey" FOREIGN KEY ("make_id") REFERENCES "vehicle_makes"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "vehicles" ADD CONSTRAINT "vehicles_make_id_model_id_fkey" FOREIGN KEY ("make_id", "model_id") REFERENCES "vehicle_models"("make_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "vehicle_owners" ADD CONSTRAINT "vehicle_owners_shop_id_fkey" FOREIGN KEY ("shop_id") REFERENCES "shops"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "vehicle_owners" ADD CONSTRAINT "vehicle_owners_shop_id_vehicle_id_fkey" FOREIGN KEY ("shop_id", "vehicle_id") REFERENCES "vehicles"("shop_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "vehicle_owners" ADD CONSTRAINT "vehicle_owners_shop_id_customer_id_fkey" FOREIGN KEY ("shop_id", "customer_id") REFERENCES "customers"("shop_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "customer_events" ADD CONSTRAINT "customer_events_shop_id_fkey" FOREIGN KEY ("shop_id") REFERENCES "shops"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "customer_events" ADD CONSTRAINT "customer_events_shop_id_customer_id_fkey" FOREIGN KEY ("shop_id", "customer_id") REFERENCES "customers"("shop_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "customer_events" ADD CONSTRAINT "customer_events_shop_id_vehicle_id_fkey" FOREIGN KEY ("shop_id", "vehicle_id") REFERENCES "vehicles"("shop_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "vehicle_catalog_misses" ADD CONSTRAINT "vehicle_catalog_misses_make_id_fkey" FOREIGN KEY ("make_id") REFERENCES "vehicle_makes"("id") ON DELETE CASCADE ON UPDATE CASCADE;
