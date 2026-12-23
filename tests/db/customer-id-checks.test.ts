import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { IdCheckLimitError } from "@/server/db";
import {
  createCustomer,
  liveRepeat,
  repeatOf,
} from "@/server/modules/customers/customers";
import {
  deleteEndedIdChecks,
  ID_CHECKS_PER_DAY,
  ID_CHECKS_PER_HOUR,
  idCheckHash,
} from "@/server/modules/customers/id-checks";
import type { Role } from "@/shared/permissions";
import { as, cleanUp, owner } from "./support/contexts";
import { eraseCustomer } from "./support/erase";
import { teamShop } from "./support/team";
import { fisica, mobile } from "../support/unique";

// Reception's identification checks, limited per person (docs/f2.md, F2-D2): by the server, then by the database alone.

let shop: Awaited<ReturnType<typeof teamShop>>;
beforeAll(async () => {
  shop = await teamShop("verificaciones");
});
afterAll(async () => {
  await shop.cleanUp();
  await cleanUp();
});

const person = (role: Role) => shop.ctx[role].profileId;
const sqlAs = (role: Role, sql: string, params: unknown[] = []) =>
  as("app_user", { person: person(role), shop: shop.shopId }, sql, params);
const check = (role: Role, id: string) =>
  sqlAs(
    role,
    "SELECT field FROM app.customer_conflicts(NULL, 'cedula_fisica', $1, NULL)",
    [id],
  );
const byId = (idNumber: string) =>
  ({ idType: "cedula_fisica", idNumber }) as const;
const counted = async (role: Role) =>
  (
    await owner.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM customer_id_checks WHERE shop_id = $1 AND profile_id = $2",
      [shop.shopId, person(role)],
    )
  ).rows[0].n;
// Costa Rica's day, and the last moment of the one before that the hour's limit no longer counts: true at any hour the tests run.
const TODAY = "date_trunc('day', now(), 'America/Costa_Rica')";
const ENDED = `least(${TODAY}, now() - interval '1 hour') - interval '1 second'`;
// Checks already made, written as the owner as app.record_id_check would, at that moment of the database's clock.
const fill = (role: Role, n: number, at = "now() - interval '1 minute'") =>
  owner.query(
    `INSERT INTO customer_id_checks (shop_id, profile_id, id_hash, created_at)
     SELECT $1, $2, encode(sha256(convert_to(gen_random_uuid()::text, 'UTF8')), 'hex'), ${at}
     FROM generate_series(1, $3)`,
    [shop.shopId, person(role), n],
  );
beforeEach(async () => {
  await owner.query("DELETE FROM customer_id_checks WHERE shop_id = $1", [
    shop.shopId,
  ]);
});

describe("the limit's numbers and hash", () => {
  it("the server's limits are the database's", async () => {
    const { rows } = await owner.query(
      "SELECT app.customer_id_checks_per_hour() AS hour, app.customer_id_checks_per_day() AS day",
    );
    expect(rows[0]).toEqual({
      hour: ID_CHECKS_PER_HOUR,
      day: ID_CHECKS_PER_DAY,
    });
  });

  it("the server's hash is the database's", async () => {
    const id = fisica();
    expect(await check("reception", id)).toEqual([]);
    const { rows } = await owner.query(
      "SELECT id_hash FROM customer_id_checks WHERE shop_id = $1 AND profile_id = $2",
      [shop.shopId, person("reception")],
    );
    expect(rows).toEqual([
      { id_hash: idCheckHash(shop.shopId, "cedula_fisica", id) },
    ]);
  });
});

describe("through the server", () => {
  it("the live check names who has the identification, and counts it once however it is written", async () => {
    const id = fisica();
    const { id: customer } = await createCustomer(shop.ctx.owner, {
      kind: "person",
      name: "Ñ Con Cédula",
      phone: mobile(),
      ...byId(id),
    });
    expect(await repeatOf(shop.ctx.reception, byId(id))).toEqual({
      field: "idNumber",
      existing: { id: customer, name: "Ñ Con Cédula" },
    });
    await repeatOf(
      shop.ctx.reception,
      byId(`${id[0]}-${id.slice(1, 5)}-${id.slice(5)}`),
    );
    expect(await counted("reception")).toBe(1);
  });

  it("past the hour's limit a new identification is refused; one checked today is still answered", async () => {
    const seen = fisica();
    expect(await repeatOf(shop.ctx.reception, byId(seen))).toBeNull();
    await fill("reception", ID_CHECKS_PER_HOUR - 1);
    await expect(
      repeatOf(shop.ctx.reception, byId(fisica())),
    ).rejects.toBeInstanceOf(IdCheckLimitError);
    expect(await repeatOf(shop.ctx.reception, byId(seen))).toBeNull();
    // The form hears it as an answer, not a failure.
    expect(await liveRepeat(shop.ctx.reception, byId(fisica()))).toEqual({
      limited: true,
    });
    expect(await liveRepeat(shop.ctx.reception, byId(seen))).toBeNull();
  });

  it("past the day's limit, with the hour free", async () => {
    await fill("reception", ID_CHECKS_PER_DAY, TODAY);
    await expect(
      repeatOf(shop.ctx.reception, byId(fisica())),
    ).rejects.toBeInstanceOf(IdCheckLimitError);
  });

  it("a save is a check too: past the limit, a new identification is not saved", async () => {
    await fill("reception", ID_CHECKS_PER_HOUR);
    await expect(
      createCustomer(shop.ctx.reception, {
        kind: "person",
        name: "Ñ Adivina",
        phone: mobile(),
        ...byId(fisica()),
      }),
    ).rejects.toBeInstanceOf(IdCheckLimitError);
  });

  it("the save after the live check costs nothing more", async () => {
    const id = fisica();
    await repeatOf(shop.ctx.reception, byId(id));
    await createCustomer(shop.ctx.reception, {
      kind: "person",
      name: "Ñ Nueva",
      phone: mobile(),
      ...byId(id),
    });
    expect(await counted("reception")).toBe(1);
  });

  it("phones are not counted, nor owners' and admins' checks", async () => {
    await fill("reception", ID_CHECKS_PER_HOUR);
    expect(await repeatOf(shop.ctx.reception, { phone: mobile() })).toBeNull();
    for (const role of ["owner", "admin"] as const) {
      expect(await repeatOf(shop.ctx[role], byId(fisica()))).toBeNull();
      expect(await counted(role)).toBe(0);
    }
  });

  it("ends with its day (F2-K2): the day before never counts, and the next check forgets it", async () => {
    await fill("reception", ID_CHECKS_PER_DAY, ENDED);
    expect(await repeatOf(shop.ctx.reception, byId(fisica()))).toBeNull();
    expect(await counted("reception")).toBe(1);
  });
});

describe("the sweep", () => {
  it("takes 100 ended rows a check, and those it leaves never count", async () => {
    await fill("reception", ID_CHECKS_PER_DAY + 50, ENDED);
    expect(await check("reception", fisica())).toEqual([]);
    expect(await counted("reception")).toBe(51);
  });

  it("the daily job takes every one of the days before, with no check after them, and keeps the day's (F2-K2)", async () => {
    await fill("reception", 120, ENDED);
    await fill("reception", 2, TODAY);
    await fill("reception", 1);
    expect(await deleteEndedIdChecks()).toBeGreaterThanOrEqual(120);
    expect(await counted("reception")).toBe(3);
  });

  it("the job's rows are the ended ones alone, and only for the job of that name", async () => {
    await fill("reception", 1, ENDED);
    await fill("reception", 1);
    const { rows } = await owner.query<{ id: string }>(
      "SELECT id FROM customer_id_checks WHERE shop_id = $1 ORDER BY created_at",
      [shop.shopId],
    );
    const drop = (job: string) =>
      as(
        "app_job",
        { job },
        "DELETE FROM customer_id_checks WHERE id = ANY ($1) RETURNING id",
        [rows.map((r) => r.id)],
      );
    expect(await drop("link_try_retention")).toEqual([]);
    expect(await drop("id_check_retention")).toEqual([rows[0]]);
  });
});

describe("the database holds it with the server skipped", () => {
  it("a new identification past the limit is refused (MB031); one checked today is not", async () => {
    const seen = fisica();
    expect(await check("reception", seen)).toEqual([]);
    await fill("reception", ID_CHECKS_PER_HOUR - 1);
    expect(await check("reception", fisica())).toBe("MB031");
    expect(await check("reception", seen)).toEqual([]);
  });

  it("writing a customer with a new identification counts, before its uniqueness can answer", async () => {
    const taken = fisica();
    await createCustomer(shop.ctx.owner, {
      kind: "person",
      name: "Ñ Ya Está",
      phone: mobile(),
      ...byId(taken),
    });
    const { id: mine } = await createCustomer(shop.ctx.owner, {
      kind: "person",
      name: "Ñ Para Cambiar",
      phone: mobile(),
    });
    await fill("reception", ID_CHECKS_PER_HOUR);
    expect(
      await sqlAs(
        "reception",
        "INSERT INTO customers (shop_id, kind, name, phone, id_type, id_number) VALUES ($1, 'person', 'Ñ Adivina', $2, 'cedula_fisica', $3)",
        [shop.shopId, mobile(), taken],
      ),
    ).toBe("MB031");
    expect(
      await sqlAs(
        "reception",
        "UPDATE customers SET id_type = 'cedula_fisica', id_number = $2 WHERE id = $1",
        [mine, taken],
      ),
    ).toBe("MB031");
    expect(
      await sqlAs(
        "reception",
        "UPDATE customers SET name = 'Ñ Cambiada' WHERE id = $1 RETURNING name",
        [mine],
      ),
    ).toEqual([{ name: "Ñ Cambiada" }]);
  });

  it("an erased customer's goes at once, whoever checked it; the other ones stay (R16, F2-K)", async () => {
    const [theirs, another] = [fisica(), fisica()];
    const { id: customer } = await createCustomer(shop.ctx.reception, {
      kind: "person",
      name: "Ñ Se Borra",
      phone: mobile(),
      ...byId(theirs),
    });
    await check("reception", another);
    const kept = () =>
      owner
        .query<{ id_hash: string }>(
          "SELECT id_hash FROM customer_id_checks WHERE shop_id = $1",
          [shop.shopId],
        )
        .then((r) => r.rows.map((x) => x.id_hash));
    const hash = (id: string) => idCheckHash(shop.shopId, "cedula_fisica", id);
    expect(await kept()).toEqual(
      expect.arrayContaining([hash(theirs), hash(another)]),
    );
    await eraseCustomer(shop.ctx.owner, customer);
    expect(await kept()).not.toContain(hash(theirs));
    expect(await kept()).toContain(hash(another));
  });

  it("a NITE searched by reception, counted as the first kind it fits, goes with its customer too", async () => {
    const nite = `31${fisica().slice(1)}`.padEnd(10, "7").slice(0, 10);
    const { id: customer } = await createCustomer(shop.ctx.owner, {
      kind: "person",
      name: "Ñ Con NITE",
      phone: mobile(),
      idType: "nite",
      idNumber: nite,
    });
    const search = await sqlAs(
      "reception",
      "SELECT customer FROM app.search_customers($1, true, true)",
      [nite],
    );
    expect(search).toEqual([{ customer }]);
    const hashes = (["cedula_juridica", "nite"] as const).map((k) =>
      idCheckHash(shop.shopId, k, nite),
    );
    const kept = async () =>
      (
        await owner.query(
          "SELECT 1 FROM customer_id_checks WHERE id_hash = ANY($1)",
          [hashes],
        )
      ).rowCount;
    expect(await kept()).toBe(1);
    await eraseCustomer(shop.ctx.owner, customer);
    expect(await kept()).toBe(0);
  });

  it("reception reads only its own checks, and writes none by hand", async () => {
    await check("reception", fisica());
    await fill("admin", 2);
    const mine = await sqlAs(
      "reception",
      "SELECT profile_id FROM customer_id_checks",
    );
    expect(mine).toEqual([{ profile_id: person("reception") }]);
    const hash = idCheckHash(shop.shopId, "cedula_fisica", fisica());
    expect(
      await sqlAs(
        "reception",
        "INSERT INTO customer_id_checks (shop_id, profile_id, id_hash) VALUES ($1, $2, $3)",
        [shop.shopId, person("reception"), hash],
      ),
    ).toBe("42501");
    expect(await sqlAs("reception", "DELETE FROM customer_id_checks")).toBe(
      "42501",
    );
  });
});
