-- Reception's identification checks swept by age, a few at a time (app.record_id_check), without reading the whole table.
CREATE INDEX "customer_id_checks_created_at_idx" ON "customer_id_checks"("created_at");
