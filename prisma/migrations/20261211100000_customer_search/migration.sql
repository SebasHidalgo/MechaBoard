-- F2-C: the customer search's columns and trigram indexes (docs/f2.md, R11).
-- The bootstrap's guards fill the columns; app.search_customers reads them (prisma/sql/bootstrap.sql, section 16).

-- Supabase keeps extensions in schema extensions; a plain Postgres gets it here.
DO $$
BEGIN
  IF to_regnamespace('extensions') IS NULL THEN
    CREATE SCHEMA extensions;
  END IF;
END
$$;
CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS unaccent WITH SCHEMA extensions;
DO $$
DECLARE
  elsewhere text;
BEGIN
  SELECT string_agg(e.extname || ' (in ' || e.extnamespace::regnamespace || ')', ', ') INTO elsewhere
  FROM pg_extension e
  WHERE e.extname IN ('pg_trgm', 'unaccent') AND e.extnamespace <> 'extensions'::regnamespace;
  IF elsewhere IS NOT NULL THEN
    RAISE EXCEPTION 'customer_search: % must be in schema extensions (ALTER EXTENSION <name> SET SCHEMA extensions), then deploy again; nothing was applied.', elsewhere;
  END IF;
END
$$;

-- The name without accents in lower case, and the phone's digits: copies of personal data, gone on erasure.
ALTER TABLE "customers" ADD COLUMN "search_name" TEXT, ADD COLUMN "search_phone" TEXT;
ALTER TABLE "customers" ADD CONSTRAINT "customers_erased_search"
  CHECK ("erased_at" IS NULL OR ("search_name" IS NULL AND "search_phone" IS NULL));
-- The plate without separators, and the make and model's names, in the same form.
ALTER TABLE "vehicles" ADD COLUMN "search_plate" TEXT, ADD COLUMN "search_car" TEXT;

CREATE INDEX "customers_search_name_idx" ON "customers" USING GIN ("search_name" extensions.gin_trgm_ops);
CREATE INDEX "customers_search_phone_idx" ON "customers" USING GIN ("search_phone" extensions.gin_trgm_ops);
CREATE INDEX "vehicles_search_plate_idx" ON "vehicles" USING GIN ("search_plate" extensions.gin_trgm_ops);
CREATE INDEX "vehicles_search_car_idx" ON "vehicles" USING GIN ("search_car" extensions.gin_trgm_ops);
