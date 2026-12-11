-- The daily cleanups take the oldest rows a batch at a time (docs/tenancy.md, "Contexts"): by these, not by reading the whole table.
CREATE INDEX "pilot_requests_consent_at_idx" ON "pilot_requests"("consent_at");

CREATE INDEX "profiles_created_at_idx" ON "profiles"("created_at");
