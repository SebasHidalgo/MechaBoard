-- F3-A: the work order of each received reception and its history (docs/f3.md, "The data model"); the bootstrap opens them, the receptions from before included.

-- ORDER_STATES' own words, in their order (src/lib/tokens.ts).
CREATE TYPE "order_state" AS ENUM ('recibido', 'diagnostico', 'aprobacion', 'reparacion', 'listo', 'entregado');

CREATE TABLE "work_orders" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "shop_id" UUID NOT NULL,
    "reception_id" UUID NOT NULL,
    "state" "order_state" NOT NULL DEFAULT 'recibido',
    "since" TIMESTAMPTZ(6) NOT NULL,
    "mechanic_id" UUID,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "delivered_from" "order_state",
    "voided_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "work_orders_pkey" PRIMARY KEY ("id"),
    -- Where reopening takes a delivered one; no other has it.
    CONSTRAINT "work_orders_delivered_from" CHECK (
      CASE WHEN "state" = 'entregado' THEN "delivered_from" IS NOT NULL AND "delivered_from" <> 'entregado'
           ELSE "delivered_from" IS NULL END)
);
CREATE UNIQUE INDEX "work_orders_shop_id_id_key" ON "work_orders"("shop_id", "id");
CREATE UNIQUE INDEX "work_orders_shop_id_reception_id_key" ON "work_orders"("shop_id", "reception_id");
CREATE INDEX "work_orders_mechanic_id_shop_id_idx" ON "work_orders"("mechanic_id", "shop_id");
ALTER TABLE "work_orders" ADD CONSTRAINT "work_orders_shop_id_fkey" FOREIGN KEY ("shop_id") REFERENCES "shops"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "work_orders" ADD CONSTRAINT "work_orders_shop_id_reception_id_fkey" FOREIGN KEY ("shop_id", "reception_id") REFERENCES "receptions"("shop_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;
-- A member of the shop; the order stays when they leave, with no one in charge.
ALTER TABLE "work_orders" ADD CONSTRAINT "work_orders_mechanic_id_shop_id_fkey" FOREIGN KEY ("mechanic_id", "shop_id") REFERENCES "memberships"("profile_id", "shop_id") ON DELETE SET NULL ("mechanic_id") ON UPDATE NO ACTION;
ALTER TABLE "work_orders" ENABLE ROW LEVEL SECURITY;

CREATE TABLE "work_order_events" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "seq" INTEGER NOT NULL GENERATED ALWAYS AS IDENTITY,
    "shop_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "action" TEXT NOT NULL,
    "from_state" "order_state",
    "to_state" "order_state",
    "revision" INTEGER NOT NULL,
    "actor_id" UUID,
    "actor_name" TEXT,
    "delivered_to" TEXT,
    "reason" TEXT,

    CONSTRAINT "work_order_events_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "work_order_events_action" CHECK ("action" IN ('created', 'moved', 'delivered', 'sent_back', 'reopened', 'voided')),
    CONSTRAINT "work_order_events_states" CHECK (
      CASE "action" WHEN 'created' THEN "from_state" IS NULL AND "to_state" = 'recibido'
                    WHEN 'voided' THEN "from_state" IS NOT NULL AND "to_state" IS NULL
                    ELSE "from_state" IS NOT NULL AND "to_state" IS NOT NULL END),
    -- Who takes a vehicle and why an order moved: an erasure may empty both (docs/f3.md, R27).
    CONSTRAINT "work_order_events_delivered_to" CHECK (
      "delivered_to" IS NULL OR ("action" = 'delivered' AND "delivered_to" = btrim("delivered_to") AND char_length("delivered_to") BETWEEN 1 AND 120)),
    CONSTRAINT "work_order_events_reason" CHECK (
      "reason" IS NULL OR ("action" IN ('delivered', 'sent_back') AND "reason" = btrim("reason") AND char_length("reason") BETWEEN 1 AND 300))
);
CREATE UNIQUE INDEX "work_order_events_seq_key" ON "work_order_events"("seq");
CREATE INDEX "work_order_events_shop_id_order_id_seq_idx" ON "work_order_events"("shop_id", "order_id", "seq");
ALTER TABLE "work_order_events" ADD CONSTRAINT "work_order_events_shop_id_fkey" FOREIGN KEY ("shop_id") REFERENCES "shops"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "work_order_events" ADD CONSTRAINT "work_order_events_shop_id_order_id_fkey" FOREIGN KEY ("shop_id", "order_id") REFERENCES "work_orders"("shop_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "work_order_events" ENABLE ROW LEVEL SECURITY;

-- An erased customer's order's texts, kept with its reception's words until they are 12 months old (R27, F2-R16).
ALTER TABLE "reception_evidence" ADD COLUMN "order_texts" JSONB NOT NULL DEFAULT '[]';
