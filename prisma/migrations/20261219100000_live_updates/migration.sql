-- F2-F2: who saved a reception last, and what a save without scripts typed when another save came first (docs/f2.md, F2-F2); signals, policies and grants are the bootstrap's (section 19).
ALTER TABLE "receptions" ADD COLUMN "updated_by" UUID;

-- One per reception and person, until they choose theirs or the other's; it goes with the draft.
CREATE TABLE "reception_conflicts" (
    "shop_id" UUID NOT NULL,
    "reception_id" UUID NOT NULL,
    "profile_id" UUID NOT NULL,
    "step" SMALLINT NOT NULL,
    "base_revision" INTEGER NOT NULL,
    "typed" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),

    CONSTRAINT "reception_conflicts_pkey" PRIMARY KEY ("reception_id", "profile_id"),
    CONSTRAINT "reception_conflicts_step" CHECK ("step" BETWEEN 2 AND 4),
    CONSTRAINT "reception_conflicts_base_revision" CHECK ("base_revision" > 0),
    -- The step's own fields as text, each within what its field takes.
    CONSTRAINT "reception_conflicts_typed" CHECK (
      jsonb_typeof("typed") = 'object'
      AND "typed" - ARRAY['broughtByName', 'broughtByPhone', 'reported', 'odometer', 'fuel'] = '{}'::jsonb
      AND jsonb_typeof(coalesce("typed" -> 'broughtByName', '""')) = 'string'
      AND jsonb_typeof(coalesce("typed" -> 'broughtByPhone', '""')) = 'string'
      AND jsonb_typeof(coalesce("typed" -> 'reported', '""')) = 'string'
      AND jsonb_typeof(coalesce("typed" -> 'odometer', '""')) = 'string'
      AND jsonb_typeof(coalesce("typed" -> 'fuel', '""')) = 'string'
      AND char_length(coalesce("typed" ->> 'broughtByName', '')) <= 120
      AND char_length(coalesce("typed" ->> 'broughtByPhone', '')) <= 40
      AND char_length(coalesce("typed" ->> 'reported', '')) <= 2000
      AND char_length(coalesce("typed" ->> 'odometer', '')) <= 20
      AND char_length(coalesce("typed" ->> 'fuel', '')) <= 1)
);

CREATE INDEX "reception_conflicts_shop_id_idx" ON "reception_conflicts"("shop_id");
CREATE INDEX "reception_conflicts_profile_id_idx" ON "reception_conflicts"("profile_id");

ALTER TABLE "reception_conflicts" ADD CONSTRAINT "reception_conflicts_shop_id_fkey" FOREIGN KEY ("shop_id") REFERENCES "shops"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "reception_conflicts" ADD CONSTRAINT "reception_conflicts_shop_id_reception_id_fkey" FOREIGN KEY ("shop_id", "reception_id") REFERENCES "receptions"("shop_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "reception_conflicts" ADD CONSTRAINT "reception_conflicts_profile_id_fkey" FOREIGN KEY ("profile_id") REFERENCES "profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
