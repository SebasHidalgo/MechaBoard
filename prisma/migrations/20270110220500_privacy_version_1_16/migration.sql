-- /privacidad's version 1.16 (src/lib/pilot.ts, PRIVACY): the check takes it, with every version it took before.
ALTER TABLE "pilot_requests" DROP CONSTRAINT "pilot_requests_privacy_version";
ALTER TABLE "pilot_requests" ADD CONSTRAINT "pilot_requests_privacy_version"
  CHECK ("privacy_version" IN ('1.0', '1.1', '1.2', '1.3', '1.4', '1.5', '1.6', '1.7', '1.8', '1.9', '1.10', '1.11', '1.12', '1.13', '1.14', '1.15', '1.16')) NOT VALID;

-- The rows already there, when none breaks it; otherwise it stays unvalidated for docs/deploy.md §5's check.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM "pilot_requests"
    WHERE "privacy_version" NOT IN ('1.0', '1.1', '1.2', '1.3', '1.4', '1.5', '1.6', '1.7', '1.8', '1.9', '1.10', '1.11', '1.12', '1.13', '1.14', '1.15', '1.16')
  ) THEN
    ALTER TABLE "pilot_requests" VALIDATE CONSTRAINT "pilot_requests_privacy_version";
  END IF;
END
$$;

-- The customer's notice 1.2 (src/lib/customer-notice.ts), with every version before it.
ALTER TABLE "receptions" DROP CONSTRAINT "receptions_notice_version";
ALTER TABLE "receptions" ADD CONSTRAINT "receptions_notice_version" CHECK (
  "notice_version" IS NULL OR ("notice_version" IN ('1.0', '1.1', '1.2') AND "accepted_at" IS NOT NULL)) NOT VALID;
ALTER TABLE "receptions" VALIDATE CONSTRAINT "receptions_notice_version";
