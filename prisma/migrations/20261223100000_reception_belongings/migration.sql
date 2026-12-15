-- F2-G2: step 6's belongings on a reception, and their note (docs/f2.md, "The data model"); the items and the roles are the bootstrap's (section 18).
ALTER TABLE "receptions" ADD COLUMN "belongings" JSONB, ADD COLUMN "belongings_note" TEXT;

-- Not recorded, or a list: none is «No deja nada». The guard holds each item (app.belongings_ok).
ALTER TABLE "receptions" ADD CONSTRAINT "receptions_belongings" CHECK (
  "belongings" IS NULL OR CASE WHEN jsonb_typeof("belongings") = 'array' THEN jsonb_array_length("belongings") <= 8 ELSE false END);
ALTER TABLE "receptions" ADD CONSTRAINT "receptions_belongings_note" CHECK (
  "belongings_note" IS NULL
  OR (char_length("belongings_note") BETWEEN 1 AND 300 AND "belongings_note" = btrim("belongings_note", E' \t\r\n')));

-- Step 5 is required from now on (R8): a draft that passed it with nothing recorded opens on it again. Triggers off: no date moves.
ALTER TABLE "receptions" DISABLE TRIGGER USER;
UPDATE "receptions" SET "step" = 4 WHERE "status" = 'draft' AND "step" >= 5 AND "damages" IS NULL;
ALTER TABLE "receptions" ENABLE TRIGGER USER;

-- A conflict's copy takes step 6's two values too.
ALTER TABLE "reception_conflicts" DROP CONSTRAINT "reception_conflicts_step";
ALTER TABLE "reception_conflicts" ADD CONSTRAINT "reception_conflicts_step" CHECK ("step" BETWEEN 2 AND 6);
ALTER TABLE "reception_conflicts" DROP CONSTRAINT "reception_conflicts_typed";
ALTER TABLE "reception_conflicts" ADD CONSTRAINT "reception_conflicts_typed" CHECK (
  jsonb_typeof("typed") = 'object'
  AND "typed" - ARRAY['broughtByName', 'broughtByPhone', 'reported', 'odometer', 'fuel', 'damages', 'belongings', 'belongingsNote'] = '{}'::jsonb
  AND jsonb_typeof(coalesce("typed" -> 'broughtByName', '""')) = 'string'
  AND jsonb_typeof(coalesce("typed" -> 'broughtByPhone', '""')) = 'string'
  AND jsonb_typeof(coalesce("typed" -> 'reported', '""')) = 'string'
  AND jsonb_typeof(coalesce("typed" -> 'odometer', '""')) = 'string'
  AND jsonb_typeof(coalesce("typed" -> 'fuel', '""')) = 'string'
  AND jsonb_typeof(coalesce("typed" -> 'damages', '""')) = 'string'
  AND jsonb_typeof(coalesce("typed" -> 'belongings', '""')) = 'string'
  AND jsonb_typeof(coalesce("typed" -> 'belongingsNote', '""')) = 'string'
  AND char_length(coalesce("typed" ->> 'broughtByName', '')) <= 120
  AND char_length(coalesce("typed" ->> 'broughtByPhone', '')) <= 40
  AND char_length(coalesce("typed" ->> 'reported', '')) <= 2000
  AND char_length(coalesce("typed" ->> 'odometer', '')) <= 20
  AND char_length(coalesce("typed" ->> 'fuel', '')) <= 1
  AND char_length(coalesce("typed" ->> 'damages', '')) <= 12000
  AND char_length(coalesce("typed" ->> 'belongings', '')) <= 2000
  AND char_length(coalesce("typed" ->> 'belongingsNote', '')) <= 300);
