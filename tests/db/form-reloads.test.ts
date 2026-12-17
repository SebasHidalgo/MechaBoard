import { createHash, randomBytes, randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, describe, expect, it } from "vitest";
import { ReloadLimitError, reloadStore, sqlState } from "@/server/db";
import { deleteExpiredReloads } from "@/server/modules/forms/retention";
import { localRuntimeUrl } from "../../tools/db/runtime-role.mjs";
import { rollback } from "./support/rollback";

// A reload's values (docs/forms.md, "A reload's values"): one person's, ten minutes, 20 at once, a GET only reads.
const owner = new pg.Pool({ connectionString: process.env.DIRECT_URL });
const runtime = new pg.Pool({
  connectionString: localRuntimeUrl(process.env.DIRECT_URL!),
});
const people: string[] = [];
afterAll(async () => {
  await owner.query("DELETE FROM form_reloads WHERE person = ANY($1)", [
    people,
  ]);
  await owner.end();
  await runtime.end();
});
const newPerson = () => {
  const p = randomUUID();
  people.push(p);
  return p;
};
const newKey = () => createHash("sha256").update(randomBytes(32)).digest("hex");
const count = async (person: string) =>
  (
    await owner.query(
      "SELECT count(*)::int AS n FROM form_reloads WHERE person = $1",
      [person],
    )
  ).rows[0].n as number;
const age = (keys: string[]) =>
  owner.query(
    "UPDATE form_reloads SET created_at = now() - interval '11 minutes', expires_at = now() - interval '1 minute' WHERE key = ANY($1)",
    [keys],
  );
const keepMany = async (person: string, n: number) => {
  const keys = Array.from({ length: n }, newKey);
  for (const k of keys) await reloadStore.keep(k, person, randomBytes(40));
  return keys;
};

// One transaction as app_form with a key and a person in its context, rolled back: its rows or its SQLSTATE.
async function asForm(
  context: { key?: string; person?: string },
  query: string,
  values: unknown[] = [],
) {
  const c = await runtime.connect();
  try {
    await c.query("BEGIN");
    await c.query("SET LOCAL ROLE app_form");
    await c.query(
      "SELECT set_config('app.form_key', $1, true), set_config('app.form_person', $2, true)",
      [context.key ?? "", context.person ?? ""],
    );
    return (await c.query(query, values)).rows;
  } catch (e) {
    return (e as { code?: string }).code;
  } finally {
    await rollback(c);
  }
}

describe("the reload store", () => {
  it("keeps a person's values ten minutes, and gives them back only to that person with that key", async () => {
    const person = newPerson();
    const key = newKey();
    const sealed = randomBytes(40);
    await reloadStore.keep(key, person, sealed);
    expect(await reloadStore.read(key, person)).toEqual(sealed);
    expect(await reloadStore.read(key, newPerson())).toBeNull();
    expect(await reloadStore.read(newKey(), person)).toBeNull();
    const [{ lives }] = (
      await owner.query(
        "SELECT expires_at - created_at AS lives FROM form_reloads WHERE key = $1",
        [key],
      )
    ).rows;
    expect(lives).toEqual({ minutes: 10 });
  });

  it("a read writes nothing: it answers while both stores are locked against every write", async () => {
    const person = newPerson();
    const [live, expired] = await keepMany(person, 2);
    await age([expired]);
    const c = await owner.connect();
    try {
      await c.query("BEGIN");
      // SHARE blocks INSERT, UPDATE and DELETE; a plain SELECT goes on.
      await c.query("LOCK TABLE form_reloads, form_submissions IN SHARE MODE");
      expect(await reloadStore.read(live, person)).not.toBeNull();
      expect(await reloadStore.read(expired, person)).toBeNull();
      expect(await reloadStore.read(newKey(), person)).toBeNull();
    } finally {
      await rollback(c);
    }
    // The expired row waits for the sweep: a read never deletes.
    expect(await count(person)).toBe(2);
  });

  it("holds 20 live rows per person: the 21st is refused, another person's are not, and expired ones do not count", async () => {
    const person = newPerson();
    const kept = await keepMany(person, 20);
    await expect(
      reloadStore.keep(newKey(), person, randomBytes(40)),
    ).rejects.toBeInstanceOf(ReloadLimitError);
    expect(await count(person)).toBe(20);
    await expect(
      reloadStore.keep(newKey(), newPerson(), randomBytes(40)),
    ).resolves.toBeUndefined();
    await age(kept.slice(0, 1));
    await expect(
      reloadStore.keep(newKey(), person, randomBytes(40)),
    ).resolves.toBeUndefined();
    // That insert swept the expired row.
    expect(await count(person)).toBe(20);
  });

  it("holds the limit when 25 arrive at once", async () => {
    const person = newPerson();
    const results = await Promise.allSettled(
      Array.from({ length: 25 }, () =>
        reloadStore.keep(newKey(), person, randomBytes(40)),
      ),
    );
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(20);
    const refused = results.filter((r) => r.status === "rejected");
    expect(refused).toHaveLength(5);
    for (const r of refused)
      expect((r as PromiseRejectedResult).reason).toBeInstanceOf(
        ReloadLimitError,
      );
    expect(await count(person)).toBe(20);
  });

  it("refuses a row past 48 000 bytes", async () => {
    const e = await reloadStore
      .keep(newKey(), newPerson(), randomBytes(48_001))
      .catch((e: unknown) => e);
    expect(sqlState(e)).toBe("23514");
  });

  it("the daily job deletes only expired rows", async () => {
    const person = newPerson();
    const keys = await keepMany(person, 3);
    await age(keys.slice(0, 2));
    expect(await deleteExpiredReloads()).toBeGreaterThanOrEqual(2);
    expect(await count(person)).toBe(1);
  });
});

describe("app_form on the reload store", () => {
  it("sees only its key's live row, for its person, and none without both", async () => {
    const person = newPerson();
    const [mine, theirs] = await keepMany(person, 2);
    const read = (context: { key?: string; person?: string }) =>
      asForm(context, "SELECT key FROM form_reloads");
    expect(await read({ key: mine, person })).toEqual([{ key: mine }]);
    expect(await read({ key: mine, person: newPerson() })).toEqual([]);
    expect(await read({ key: mine })).toEqual([]);
    expect(await read({ person })).toEqual([]);
    expect(await read({ key: theirs, person })).toEqual([{ key: theirs }]);
  });

  it("writes only its key, for its person, once, with the database's dates", async () => {
    const person = newPerson();
    const key = newKey();
    const insert = (sql: string, values: unknown[]) =>
      asForm({ key, person }, sql, values);
    const plain =
      "INSERT INTO form_reloads (key, person, sealed) VALUES ($1, $2, $3)";
    expect(await insert(plain, [newKey(), person, randomBytes(4)])).toBe(
      "42501",
    );
    expect(await insert(plain, [key, newPerson(), randomBytes(4)])).toBe(
      "42501",
    );
    expect(
      await insert(
        "INSERT INTO form_reloads (key, person, sealed, expires_at) VALUES ($1, $2, $3, now() + interval '1 year')",
        [key, person, randomBytes(4)],
      ),
    ).toBe("42501");
    expect(await insert(plain, [key, person, randomBytes(4)])).toEqual([]);
    for (const sql of [
      "UPDATE form_reloads SET sealed = '\\x00' WHERE key = $1",
      "DELETE FROM form_reloads WHERE key = $1",
    ])
      expect(await asForm({ key, person }, sql, [key])).toBe("42501");
  });

  it("no other role reads it", async () => {
    for (const role of [
      "app_user",
      "app_self",
      "app_pilot",
      "app_job",
      "app_operator",
      "app_guest",
      "app_catalog",
    ]) {
      const c = await runtime.connect();
      try {
        await c.query("BEGIN");
        await c.query(`SET LOCAL ROLE ${role}`);
        const code = await c
          .query("SELECT sealed FROM form_reloads LIMIT 1")
          .then(
            () => null,
            (e: { code?: string }) => e.code,
          );
        expect([role, code]).toEqual([role, "42501"]);
      } finally {
        await rollback(c);
      }
    }
  });
});
