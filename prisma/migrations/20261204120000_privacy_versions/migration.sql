-- A pilot request cites only a notice /privacidad published (src/lib/pilot.ts, PRIVACY): checked for every new row at once.
ALTER TABLE "pilot_requests" ADD CONSTRAINT "pilot_requests_privacy_version"
  CHECK ("privacy_version" IN ('1.0', '1.1', '1.2', '1.3', '1.4', '1.5', '1.6')) NOT VALID;

-- The rows already there, when none breaks it; otherwise it stays unvalidated for docs/deploy.md §5's check.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM "pilot_requests"
    WHERE "privacy_version" NOT IN ('1.0', '1.1', '1.2', '1.3', '1.4', '1.5', '1.6')
  ) THEN
    ALTER TABLE "pilot_requests" VALIDATE CONSTRAINT "pilot_requests_privacy_version";
  END IF;
END
$$;
