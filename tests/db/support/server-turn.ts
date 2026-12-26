import { basename } from "node:path";
import { beforeAll, expect } from "vitest";
import { serverTurn } from "../../../tools/db/server-turn.mjs";
import { ALONE } from "./alone";

// Roles are the server's, not a database's: README, "Database suites side by side".
beforeAll(async () => {
  const file = expect.getState().testPath;
  if (!file) throw new Error("Vitest names no test file.");
  return serverTurn(process.env.DIRECT_URL!, ALONE.includes(basename(file)));
}, 16 * 60_000);
