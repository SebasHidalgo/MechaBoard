-- F2-K2: a customer's data ends with time (docs/f2.md, R15): the notice given, or until when the owner keeps them.
CREATE TABLE "customer_retention" (
    "shop_id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "noticed_at" TIMESTAMPTZ(6),
    "kept_until" TIMESTAMPTZ(6),

    CONSTRAINT "customer_retention_pkey" PRIMARY KEY ("shop_id", "customer_id"),
    CONSTRAINT "customer_retention_state" CHECK (num_nonnulls("noticed_at", "kept_until") = 1)
);
CREATE INDEX "customer_retention_noticed_at_idx" ON "customer_retention"("noticed_at");
ALTER TABLE "customer_retention" ADD CONSTRAINT "customer_retention_shop_id_fkey" FOREIGN KEY ("shop_id") REFERENCES "shops"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "customer_retention" ADD CONSTRAINT "customer_retention_shop_id_customer_id_fkey" FOREIGN KEY ("shop_id", "customer_id") REFERENCES "customers"("shop_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "customer_retention" ENABLE ROW LEVEL SECURITY;

-- The daily job's search for who is due.
CREATE INDEX "customers_created_at_idx" ON "customers"("created_at");

-- Equipo's Historial says whose data was downloaded or kept, until that customer is erased.
ALTER TABLE "membership_events" ADD COLUMN "customer_id" UUID;
CREATE INDEX "membership_events_shop_id_customer_id_idx" ON "membership_events"("shop_id", "customer_id");
ALTER TABLE "membership_events" ADD CONSTRAINT "membership_events_shop_id_customer_id_fkey" FOREIGN KEY ("shop_id", "customer_id") REFERENCES "customers"("shop_id", "id") ON DELETE SET NULL ("customer_id") ON UPDATE NO ACTION;
