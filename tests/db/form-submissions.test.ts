import { createHash, randomBytes } from "node:crypto";
import pg from "pg";
import { afterAll, describe, expect, it } from "vitest";
import { formStore } from "@/server/db";
import { localRuntimeUrl } from "../../tools/db/runtime-role.mjs";
import { rollback } from "./support/rollback";

// The one-time form tokens' store: docs/forms.md.
const owner = new pg.Pool({ connectionString: process.env.DIRECT_URL });
const runtime = new pg.Pool({
  connectionString: localRuntimeUrl(process.env.DIRECT_URL!),
});
const keys: string[] = [];
afterAll(async () => {
  await owner.query("DELETE FROM form_submissions WHERE key = ANY($1)", [keys]);
  await owner.end();
  await runtime.end();
});
const newKey = () => {
  const k = createHash("sha256").update(randomBytes(32)).digest("hex");
  keys.push(k);
  return k;
};
const row = async (key: string) =>
  (
    await owner.query(
      "SELECT answer, expires_at - created_at AS lives FROM form_submissions WHERE key = $1",
      [key],
    )
  ).rows[0] as
    { answer: Buffer | null; lives: { minutes?: number } } | undefined;

// One transaction as app_form with `key` in its context, rolled back: its rows or its SQLSTATE.
async function asForm(
  key: string | null,
  query: string,
  values: unknown[] = [],
) {
  const c = await runtime.connect();
  try {
    await c.query("BEGIN");
    await c.query("SET LOCAL ROLE app_form");
    if (key)
      await c.query("SELECT set_config('app.form_key', $1, true)", [key]);
    return (await c.query(query, values)).rows;
  } catch (e) {
    return (e as { code?: string }).code;
  } finally {
    await rollback(c);
  }
}

describe("the form store", () => {
  it("claims a new key once: the second claim finds it on its way, then its answer", async () => {
    const key = newKey();
    expect(await formStore.claim(key)).toEqual({ state: "new" });
    expect(await formStore.claim(key)).toEqual({ state: "pending" });
    const sealed = randomBytes(40);
    await formStore.answer(key, sealed);
    expect(await formStore.claim(key)).toEqual({ state: "answered", sealed });
    // As long as a sign-in code: a page restored later sends anew.
    expect((await row(key))?.lives).toEqual({ minutes: 10 });
  });

  it("an answer is written once", async () => {
    const key = newKey();
    await formStore.claim(key);
    const first = randomBytes(40);
    await formStore.answer(key, first);
    await formStore.answer(key, randomBytes(40));
    expect((await row(key))?.answer).toEqual(first);
  });

  it("gives back only a key still on its way", async () => {
    const pending = newKey();
    await formStore.claim(pending);
    await formStore.release(pending);
    expect(await row(pending)).toBeUndefined();
    const answered = newKey();
    await formStore.claim(answered);
    await formStore.answer(answered, randomBytes(40));
    await formStore.release(answered);
    expect(await row(answered)).toBeDefined();
  });

  it("two claims of one key at once: exactly one is new", async () => {
    const key = newKey();
    const claims = await Promise.all(
      Array.from({ length: 6 }, () => formStore.claim(key)),
    );
    expect(claims.filter((c) => c.state === "new")).toHaveLength(1);
  });

  it("an expired key is new again, and the next claim sweeps every expired row", async () => {
    const expired = newKey();
    const other = newKey();
    for (const k of [expired, other]) {
      await formStore.claim(k);
      await formStore.answer(k, randomBytes(40));
    }
    await owner.query(
      "UPDATE form_submissions SET expires_at = now() - interval '1 second' WHERE key = ANY($1)",
      [[expired, other]],
    );
    expect(await formStore.claim(expired)).toEqual({ state: "new" });
    expect(await row(other)).toBeUndefined();
    expect((await row(expired))?.answer).toBeNull();
  });

  it("sweeps a bounded number of expired rows per claim, so a backlog never stalls one", async () => {
    const backlog = Array.from({ length: 1000 }, newKey);
    await owner.query(
      "INSERT INTO form_submissions (key, expires_at) SELECT unnest($1::text[]), now() - interval '1 minute'",
      [backlog],
    );
    const left = async () =>
      (
        await owner.query(
          "SELECT count(*)::int AS n FROM form_submissions WHERE key = ANY($1)",
          [backlog],
        )
      ).rows[0].n as number;
    // The insert above swept its own first 100, as the owner.
    expect(await left()).toBe(900);
    expect(await formStore.claim(newKey())).toEqual({ state: "new" });
    expect(await left()).toBe(800);
    // Claims at once sweep different rows: none waits on another.
    await Promise.all(
      Array.from({ length: 8 }, () => formStore.claim(newKey())),
    );
    expect(await left()).toBe(0);
  });

  it("sweeps at most 100 even on the plan that runs the batch's query again for each row", async () => {
    // A new session: one that ran the sweep before keeps its first plan.
    const c = new pg.Client({ connectionString: process.env.DIRECT_URL });
    await c.connect();
    try {
      await c.query("BEGIN");
      for (const off of [
        "hashjoin",
        "mergejoin",
        "hashagg",
        "material",
        "sort",
      ])
        await c.query(`SET LOCAL enable_${off} = off`);
      const expired = async () =>
        (
          await c.query(
            "SELECT count(*)::int AS n FROM form_submissions WHERE expires_at <= now()",
          )
        ).rows[0].n as number;
      const before = await expired();
      await c.query(
        "INSERT INTO form_submissions (key, expires_at) SELECT unnest($1::text[]), now() - interval '1 minute'",
        [Array.from({ length: 300 }, newKey)],
      );
      expect(await expired()).toBe(before + 200);
    } finally {
      await c.query("ROLLBACK").catch(() => {});
      await c.end();
    }
  });
});

describe("app_form", () => {
  it("sees only the row its context names, and none without one", async () => {
    const mine = newKey();
    const theirs = newKey();
    for (const k of [mine, theirs]) await formStore.claim(k);
    expect(
      await asForm(mine, "SELECT key FROM form_submissions ORDER BY key"),
    ).toEqual([{ key: mine }]);
    expect(await asForm(null, "SELECT key FROM form_submissions")).toEqual([]);
    expect(
      await asForm(
        mine,
        "WITH d AS (DELETE FROM form_submissions WHERE key = $1 RETURNING 1) SELECT count(*)::int AS n FROM d",
        [theirs],
      ),
    ).toEqual([{ n: 0 }]);
  });

  it("writes no row but its own, dates none and keys none in another shape", async () => {
    const mine = newKey();
    expect(
      await asForm(mine, "INSERT INTO form_submissions (key) VALUES ($1)", [
        newKey(),
      ]),
    ).toBe("42501");
    expect(
      await asForm(
        mine,
        "INSERT INTO form_submissions (key, expires_at) VALUES ($1, now() + interval '1 year')",
        [mine],
      ),
    ).toBe("42501");
    const odd = "not-a-key";
    expect(
      await asForm(odd, "INSERT INTO form_submissions (key) VALUES ($1)", [
        odd,
      ]),
    ).toBe("23514");
  });

  it.each([
    "shops",
    "profiles",
    "memberships",
    "invitations",
    "pilot_requests",
  ])("reads nothing of %s", async (table) => {
    expect(
      await asForm(newKey(), `SELECT 1 FROM public.${table} LIMIT 1`),
    ).toBe("42501");
  });
});
