-- F2-K2: a session on a customer's link may end before its 30 minutes or 7 days, with its link (docs/f2.md, R10).
ALTER TABLE "link_sessions" DROP CONSTRAINT "link_sessions_expires_at";
ALTER TABLE "link_sessions" ADD CONSTRAINT "link_sessions_expires_at" CHECK (
  "expires_at" > "created_at"
  AND "expires_at" <= "created_at" + CASE WHEN "remembered" THEN interval '168 hours' ELSE interval '30 minutes' END);
