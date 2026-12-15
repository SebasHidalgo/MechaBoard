-- F2-G: step 5's marks on a reception, and the drawing they were made on (docs/f2.md, "The data model"); the zones, the kinds and the roles are the bootstrap's (section 18).
ALTER TABLE "receptions" ADD COLUMN "damage_drawing" TEXT, ADD COLUMN "damages" JSONB;

-- Not recorded, or a list on a drawing: none is «Sin daños visibles». The guard holds each mark (app.damages_ok).
ALTER TABLE "receptions" ADD CONSTRAINT "receptions_damages" CHECK (
  ("damages" IS NULL) = ("damage_drawing" IS NULL)
  AND ("damages" IS NULL OR CASE WHEN jsonb_typeof("damages") = 'array' THEN jsonb_array_length("damages") <= 40 ELSE false END));

-- A conflict's copy takes step 5's marks too, as the step's one value.
ALTER TABLE "reception_conflicts" DROP CONSTRAINT "reception_conflicts_step";
ALTER TABLE "reception_conflicts" ADD CONSTRAINT "reception_conflicts_step" CHECK ("step" BETWEEN 2 AND 5);
ALTER TABLE "reception_conflicts" DROP CONSTRAINT "reception_conflicts_typed";
ALTER TABLE "reception_conflicts" ADD CONSTRAINT "reception_conflicts_typed" CHECK (
  jsonb_typeof("typed") = 'object'
  AND "typed" - ARRAY['broughtByName', 'broughtByPhone', 'reported', 'odometer', 'fuel', 'damages'] = '{}'::jsonb
  AND jsonb_typeof(coalesce("typed" -> 'broughtByName', '""')) = 'string'
  AND jsonb_typeof(coalesce("typed" -> 'broughtByPhone', '""')) = 'string'
  AND jsonb_typeof(coalesce("typed" -> 'reported', '""')) = 'string'
  AND jsonb_typeof(coalesce("typed" -> 'odometer', '""')) = 'string'
  AND jsonb_typeof(coalesce("typed" -> 'fuel', '""')) = 'string'
  AND jsonb_typeof(coalesce("typed" -> 'damages', '""')) = 'string'
  AND char_length(coalesce("typed" ->> 'broughtByName', '')) <= 120
  AND char_length(coalesce("typed" ->> 'broughtByPhone', '')) <= 40
  AND char_length(coalesce("typed" ->> 'reported', '')) <= 2000
  AND char_length(coalesce("typed" ->> 'odometer', '')) <= 20
  AND char_length(coalesce("typed" ->> 'fuel', '')) <= 1
  AND char_length(coalesce("typed" ->> 'damages', '')) <= 12000);
