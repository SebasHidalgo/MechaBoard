-- Runs before every migration (pnpm db:migrate / db:deploy); idempotent.
-- Deny by default: tables, sequences and functions created in public (by this role, as Prisma does)
-- get no privileges for Supabase's Data API roles, so a deploy that stops before the RLS bootstrap
-- still exposes nothing. A table that needs the Data API or Realtime gets explicit grants plus RLS policies.
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM anon, authenticated;
-- Postgres grants EXECUTE on new functions to PUBLIC globally; a per-schema revoke cannot remove that.
ALTER DEFAULT PRIVILEGES REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
-- Existing objects too (pilot_requests, _prisma_migrations): none is meant for the Data API yet.
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated;
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC, anon, authenticated;
