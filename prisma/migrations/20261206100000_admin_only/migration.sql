-- Admin-only (F1-L, docs/tenancy.md): an admin who also holds a membership stops the deploy first; nothing is deleted.
DO $$
DECLARE
  n integer := (SELECT count(DISTINCT a."profile_id")
                FROM "platform_admins" a JOIN "memberships" m ON m."profile_id" = a."profile_id");
BEGIN
  IF n > 0 THEN
    RAISE EXCEPTION 'admin_only: % admin(s) also hold a shop membership. Find them with: select a.profile_id, m.shop_id, m.role from platform_admins a join memberships m on m.profile_id = a.profile_id; then either delete that row from platform_admins or move the shop to another account, and deploy again; nothing was applied.', n;
  END IF;
END
$$;

-- A shop invitation is for a new person (named) or an existing account (no name asked).
CREATE TYPE "shop_invitation_kind" AS ENUM ('new_person', 'existing_account');

-- The default keeps production's code before F1-L, which names no kind, writing new people's invitations.
ALTER TABLE "shop_invitations"
  ADD COLUMN "kind" "shop_invitation_kind" NOT NULL DEFAULT 'new_person',
  ALTER COLUMN "person_name" DROP NOT NULL,
  DROP CONSTRAINT "shop_invitations_person_name",
  ADD CONSTRAINT "shop_invitations_person_name"
    CHECK (("kind" = 'new_person') = ("person_name" IS NOT NULL)
           AND ("person_name" IS NULL
                OR (char_length("person_name") BETWEEN 1 AND 120
                    AND "person_name" = btrim("person_name", E' \t\r\n'))));

-- The quota needs a request's IP hash for an hour only: the daily job empties it after that.
ALTER TABLE "pilot_requests" ALTER COLUMN "ip_hash" DROP NOT NULL;
