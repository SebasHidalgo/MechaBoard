import pg from "pg";
import { afterAll, expect, it } from "vitest";
import {
  localRuntimeUrl,
  newRuntimePassword,
  setLocalRuntimePassword,
  setRuntimePassword,
} from "../../tools/db/runtime-role.mjs";

// The runtime role's password reaches the database only as its SCRAM verifier, made on this side
// (the hosted one too: the hosted deploy's --runtime-password). A login with the password works;
// the verifier itself is no password.
const url = process.env.DIRECT_URL!;
const owner = new pg.Client({ connectionString: url });
afterAll(async () => {
  await setLocalRuntimePassword(owner, url);
  await owner.end();
});

const login = async (password: string) => {
  const u = new URL(localRuntimeUrl(url));
  u.password = password;
  const c = new pg.Client({ connectionString: u.toString() });
  try {
    await c.connect();
    return (await c.query("SELECT current_user AS who")).rows[0].who;
  } catch (e) {
    return (e as { code?: string }).code;
  } finally {
    await c.end().catch(() => {});
  }
};

it("sets a password Postgres checks a login with, and keeps only its verifier", async () => {
  await owner.connect();
  const password = newRuntimePassword();
  expect(password).toMatch(/^[A-Za-z0-9_-]{43}$/);
  await setRuntimePassword(owner, password);
  expect(await login(password)).toBe("mechaboard_runtime");
  expect(await login(`${password}x`)).toBe("28P01");
  // The previous one no longer works.
  expect(await login("mechaboard-runtime-local")).toBe("28P01");
});
