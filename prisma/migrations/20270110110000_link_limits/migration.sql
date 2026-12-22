-- F2-J5: ten wrong codes in a row lock a customer's link, and a session remembered for 7 days on one device (docs/f2.md, R10).
ALTER TABLE "reception_links" ADD COLUMN "wrong_codes" SMALLINT NOT NULL DEFAULT 0;
ALTER TABLE "reception_links" ADD COLUMN "locked_at" TIMESTAMPTZ(6);
ALTER TABLE "reception_links" ADD CONSTRAINT "reception_links_wrong_codes" CHECK ("wrong_codes" BETWEEN 0 AND 10);
ALTER TABLE "reception_links" ADD CONSTRAINT "reception_links_locked_at" CHECK (("locked_at" IS NOT NULL) = ("wrong_codes" = 10));

-- Hours, not days: a day's length would follow the session's time zone.
ALTER TABLE "link_sessions" ADD COLUMN "remembered" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "link_sessions" DROP CONSTRAINT "link_sessions_expires_at";
ALTER TABLE "link_sessions" ADD CONSTRAINT "link_sessions_expires_at" CHECK (
  "expires_at" = "created_at" + CASE WHEN "remembered" THEN interval '168 hours' ELSE interval '30 minutes' END);
