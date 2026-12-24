-- F2-K2: the version of the customer's privacy notice in force at each acceptance, beside its text's (docs/f2.md, R14); those made before have none.
ALTER TABLE "receptions" ADD COLUMN "notice_version" TEXT;
ALTER TABLE "receptions" ADD CONSTRAINT "receptions_notice_version" CHECK (
  "notice_version" IS NULL OR ("notice_version" IN ('1.0', '1.1') AND "accepted_at" IS NOT NULL)) NOT VALID;
ALTER TABLE "receptions" VALIDATE CONSTRAINT "receptions_notice_version";
