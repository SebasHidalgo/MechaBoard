-- F2-K2: a save from a form opened before someone else's is refused (docs/forms.md, "Someone else's save"): each row counts the changes its form shows, and says who saved last.
ALTER TABLE "customers" ADD COLUMN "revision" INTEGER NOT NULL DEFAULT 1, ADD COLUMN "updated_by" UUID;
ALTER TABLE "vehicles" ADD COLUMN "revision" INTEGER NOT NULL DEFAULT 1, ADD COLUMN "updated_by" UUID;
ALTER TABLE "shops" ADD COLUMN "revision" INTEGER NOT NULL DEFAULT 1, ADD COLUMN "updated_by" UUID;
ALTER TABLE "profiles" ADD COLUMN "revision" INTEGER NOT NULL DEFAULT 1;
