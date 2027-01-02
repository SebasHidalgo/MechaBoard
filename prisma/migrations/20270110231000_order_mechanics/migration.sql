-- F3-C: who an order is given to, and taken from, in its history (docs/f3.md, R16, R21); the bootstrap holds who may.

-- No foreign key, as actor_id; the names as they were then, which outlive their time in the shop.
ALTER TABLE "work_order_events" ADD COLUMN "to_mechanic_id" UUID;
ALTER TABLE "work_order_events" ADD COLUMN "to_mechanic_name" TEXT;
ALTER TABLE "work_order_events" ADD COLUMN "from_mechanic_id" UUID;
ALTER TABLE "work_order_events" ADD COLUMN "from_mechanic_name" TEXT;

ALTER TABLE "work_order_events" DROP CONSTRAINT "work_order_events_action";
ALTER TABLE "work_order_events" ADD CONSTRAINT "work_order_events_action" CHECK (
  "action" IN ('created', 'moved', 'delivered', 'sent_back', 'reopened', 'voided', 'assigned', 'unassigned', 'mechanic_left'));
ALTER TABLE "work_order_events" DROP CONSTRAINT "work_order_events_states";
ALTER TABLE "work_order_events" ADD CONSTRAINT "work_order_events_states" CHECK (
  CASE WHEN "action" = 'created' THEN "from_state" IS NULL AND "to_state" = 'recibido'
       WHEN "action" = 'voided' THEN "from_state" IS NOT NULL AND "to_state" IS NULL
       WHEN "action" IN ('assigned', 'unassigned', 'mechanic_left') THEN "from_state" IS NULL AND "to_state" IS NULL
       ELSE "from_state" IS NOT NULL AND "to_state" IS NOT NULL END);
-- Given to someone, or left with no one; a delivery reopened once its mechanic left the shop says whom it lost.
ALTER TABLE "work_order_events" ADD CONSTRAINT "work_order_events_mechanics" CHECK (
  CASE WHEN "action" = 'assigned' THEN "to_mechanic_id" IS NOT NULL AND "to_mechanic_id" IS DISTINCT FROM "from_mechanic_id"
       WHEN "action" IN ('unassigned', 'mechanic_left') THEN "to_mechanic_id" IS NULL AND "from_mechanic_id" IS NOT NULL
       WHEN "action" = 'reopened' THEN "to_mechanic_id" IS NULL
       ELSE num_nonnulls("to_mechanic_id", "from_mechanic_id") = 0 END
  AND ("to_mechanic_id" IS NOT NULL OR "to_mechanic_name" IS NULL)
  AND ("from_mechanic_id" IS NOT NULL OR "from_mechanic_name" IS NULL));
