-- F2-K2: an erased draft's line names no vehicle (docs/f2.md, R16); those written by F2-K's first preview did.
UPDATE "membership_events" SET "vehicle_id" = NULL WHERE "action" = 'reception.erased' AND "vehicle_id" IS NOT NULL;
