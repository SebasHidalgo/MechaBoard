import { setTimeout } from "node:timers/promises";
import { beforeEach } from "vitest";
import { clearOfMidnight } from "../../support/midnight";

// Postgres's clock cannot be set: a test starts where «hoy» stays one day to its end (vitest.db.config.mts, testTimeout).
const LONGEST = 30_000;
beforeEach(() => setTimeout(clearOfMidnight(LONGEST)), LONGEST + 10_000);
