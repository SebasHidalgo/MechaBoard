-- Retention (docs/tenancy.md): a request consented in the future would outlive /privacidad's 12 months, so stop first.
DO $$
DECLARE
  ahead integer := (SELECT count(*) FROM "pilot_requests" WHERE "consent_at" > now() + interval '1 day');
BEGIN
  IF ahead > 0 THEN
    RAISE EXCEPTION 'pilot_retention: % pilot request(s) have a consent date in the future, which the retention job would never reach. Set their consent_at to their created_at, then deploy again; nothing was applied.', ahead;
  END IF;
END
$$;

-- Set by hand when a pilot shop becomes a client (docs/deploy.md §13): the job then keeps its request.
ALTER TABLE "pilot_requests" ADD COLUMN "client_since" TIMESTAMPTZ(6);
