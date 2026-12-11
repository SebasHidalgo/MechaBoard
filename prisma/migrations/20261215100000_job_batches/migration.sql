-- The daily jobs F2-E2 bounded (docs/tenancy.md, "Contexts"): the hashes still to clear, oldest first, without reading every request.
CREATE INDEX "pilot_requests_ip_due_idx" ON "pilot_requests"("created_at") WHERE ip_hash IS NOT NULL;
