import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Role } from "@/shared/permissions";
import { as, owner } from "./support/contexts";
import { rollback } from "./support/rollback";
import { teamShop } from "./support/team";
import { mobile, plateOf } from "../support/unique";
import { delivered } from "../support/delivered";

// The estimated date (docs/f2.md, R8, F2-J3): received without one, set after the diagnosis by the roles that receive, each change a line.

type Team = Awaited<ReturnType<typeof teamShop>>;
let shop: Team;
beforeAll(async () => {
  shop = await teamShop("fecha estimada");
});
afterAll(() => shop.cleanUp());

const ctx = (role: Role, settings?: Record<string, string>) => ({
  person: shop.ctx[role].profileId,
  shop: shop.shopId,
  ...(settings && { settings }),
});
const ANSWERED =
  "reported = 'Ruido al frenar.', odometer_km = 45200, fuel = 2, damages = '[]', belongings = '[]', photos_none_reason = 'Llovía.'";
const TERMS =
  "terms_version = '1.1', notice_version = '1.1', terms_text = 'El cliente revisó y está de acuerdo.'";

async function draft() {
  const c = await owner.query(
    "INSERT INTO customers (shop_id, kind, name, phone, email) VALUES ($1, 'person', 'Ana Ñ Fecha', $2, 'ana.fecha@example.com') RETURNING id",
    [shop.shopId, `+506${mobile()}`],
  );
  const v = await owner.query(
    "INSERT INTO vehicles (shop_id, customer_id, plate, type) VALUES ($1, $2, $3, 'automobile') RETURNING id",
    [shop.shopId, c.rows[0].id, plateOf("FE")],
  );
  const rows = await as(
    "app_user",
    ctx("reception"),
    "INSERT INTO receptions (shop_id, vehicle_id) VALUES ($1, $2) RETURNING id",
    [shop.shopId, v.rows[0].id],
  );
  if (typeof rows === "string") throw new Error(rows);
  const id = rows[0].id as string;
  for (const set of ["step = 2", `${ANSWERED}, step = 7`]) {
    const r = await as(
      "app_user",
      ctx("reception"),
      `UPDATE receptions SET ${set} WHERE id = $1 RETURNING id`,
      [id],
    );
    if (typeof r === "string") throw new Error(r);
  }
  return { id, customer: c.rows[0].id as string };
}
const receive = (id: string, set = `accepted_by = 'Ana Ñ Fecha', ${TERMS}`) =>
  as(
    "app_user",
    ctx("reception"),
    `UPDATE receptions SET status = 'received', ${set} WHERE id = $1 RETURNING promised_at, accepted_via, number`,
    [id],
  );
async function received() {
  const d = await draft();
  const r = await receive(d.id);
  if (typeof r === "string") throw new Error(r);
  return d;
}
// As the server sets it: a statement that says it sets the estimated date (app.estimating).
const estimate = (
  id: string,
  at: string,
  role: Role = "reception",
  extra = "",
) =>
  as(
    "app_user",
    ctx(role, { "app.estimating": "on" }),
    `UPDATE receptions SET promised_at = ${at}${extra} WHERE id = $1 RETURNING promised_at, reported`,
    [id],
  );
const lines = (id: string) =>
  owner
    .query(
      "SELECT estimated_at, actor_id, created_at FROM reception_estimates WHERE reception_id = $1 ORDER BY created_at, id",
      [id],
    )
    .then((r) => r.rows);
const row = (id: string) =>
  owner
    .query(
      "SELECT promised_at, reported, status, revision FROM receptions WHERE id = $1",
      [id],
    )
    .then((r) => r.rows[0]);

describe("receiving without a date", () => {
  it("receives with no estimated date, under the acceptance text 1.1", async () => {
    const d = await draft();
    const r = await receive(d.id);
    expect(r).toMatchObject([{ promised_at: null, accepted_via: "counter" }]);
    expect(await lines(d.id)).toEqual([]);
  });

  it("never under the text 1.0, which named a date: at the counter or through the link", async () => {
    const OLD =
      "terms_version = '1.0', notice_version = '1.1', terms_text = 'El cliente revisó y está de acuerdo.'";
    for (const set of [
      `accepted_by = 'Ana Ñ Fecha', ${OLD}`,
      `accepted_via = 'link', ${OLD}`,
    ]) {
      const d = await draft();
      expect(await receive(d.id, set)).toBe("23514");
      expect((await row(d.id)).status).toBe("draft");
      // The same receipt under 1.1 goes through: the version alone was refused.
      expect(await receive(d.id, set.replace("'1.0'", "'1.1'"))).toHaveLength(
        1,
      );
    }
  });
});

describe("setting the estimated date", () => {
  it("is set by reception on another day, with a line naming who and when", async () => {
    const d = await received();
    await owner.query(
      "ALTER TABLE receptions DISABLE TRIGGER receptions_guard",
    );
    try {
      await owner.query(
        "UPDATE receptions SET received_at = received_at - interval '3 days' WHERE id = $1",
        [d.id],
      );
    } finally {
      await owner.query(
        "ALTER TABLE receptions ENABLE TRIGGER receptions_guard",
      );
    }
    const r = await estimate(d.id, "now() + interval '2 days'");
    expect(r).toHaveLength(1);
    const [line] = await lines(d.id);
    expect(line.actor_id).toBe(shop.ctx.reception.profileId);
    expect(line.estimated_at).toEqual(
      (r as { promised_at: Date }[])[0].promised_at,
    );
  });

  it("changes later, each change its own line", async () => {
    const d = await received();
    expect(
      await estimate(d.id, "now() + interval '2 days'", "admin"),
    ).toHaveLength(1);
    expect(
      await estimate(d.id, "now() + interval '5 days'", "owner"),
    ).toHaveLength(1);
    const all = await lines(d.id);
    expect(all.map((l) => l.actor_id)).toEqual([
      shop.ctx.admin.profileId,
      shop.ctx.owner.profileId,
    ]);
    expect(all[1].estimated_at).toEqual((await row(d.id)).promised_at);
  });

  it("is never in the past", async () => {
    const d = await received();
    expect(await estimate(d.id, "now() - interval '1 hour'")).toBe("23514");
    expect((await row(d.id)).promised_at).toBeNull();
  });

  it("is never a year or more after the receipt", async () => {
    const d = await received();
    expect(await estimate(d.id, "received_at + interval '1 year'")).toBe(
      "23514",
    );
    expect(await lines(d.id)).toEqual([]);
    expect(
      await estimate(
        d.id,
        "received_at + interval '1 year' - interval '1 hour'",
      ),
    ).toHaveLength(1);
  });

  it("is never cleared once set", async () => {
    const d = await received();
    await estimate(d.id, "now() + interval '2 days'");
    expect(await estimate(d.id, "NULL")).toBe("23514");
  });

  it("changes nothing else of the reception", async () => {
    const d = await received();
    const r = await estimate(
      d.id,
      "now() + interval '2 days'",
      "reception",
      ", reported = 'Otra cosa.'",
    );
    expect(r).toMatchObject([{ reported: "Ruido al frenar." }]);
  });

  it("is never set by a mechanic", async () => {
    const d = await received();
    expect(
      await estimate(d.id, "now() + interval '2 days'", "mechanic"),
    ).toEqual([]);
    expect(await lines(d.id)).toEqual([]);
  });

  it("is never set on a voided reception", async () => {
    const d = await received();
    await as(
      "app_user",
      ctx("owner", { "app.correcting": "on" }),
      "UPDATE receptions SET status = 'voided', void_reason = 'Por error.' WHERE id = $1",
      [d.id],
    );
    expect(await estimate(d.id, "now() + interval '2 days'")).toBe("MB036");
  });

  it("is never set on a draft", async () => {
    const d = await draft();
    await estimate(d.id, "now() + interval '2 days'");
    expect((await row(d.id)).promised_at).toBeNull();
    expect(await lines(d.id)).toEqual([]);
  });

  it("is refused once the customer is erased, and a date already set stays (MB029, F2-K2)", async () => {
    const d = await received();
    expect(await estimate(d.id, "now() + interval '1 day'")).toHaveLength(1);
    await delivered({ customer: d.customer });
    await as(
      "app_user",
      ctx("owner"),
      "UPDATE customers SET erased_at = now() WHERE id = $1",
      [d.customer],
    );
    const was = [await row(d.id), await lines(d.id)];
    expect(was[0].promised_at).not.toBeNull();
    for (const at of ["now() + interval '2 days'", "NULL"])
      expect(await estimate(d.id, at)).toBe("MB029");
    expect([await row(d.id), await lines(d.id)]).toEqual(was);
  });

  it("is never written when receiving, by a member or the database's owner", async () => {
    const d = await draft();
    expect(
      await receive(
        d.id,
        `promised_at = now() + interval '1 day', accepted_by = 'Ana Ñ Fecha', ${TERMS}`,
      ),
    ).toBe("MB049");
    await expect(
      owner.query(
        `UPDATE receptions SET status = 'received', promised_at = now() + interval '1 day', accepted_by = 'Ana Ñ Fecha', accepted_staff_id = gen_random_uuid(), ${TERMS} WHERE id = $1`,
        [d.id],
      ),
    ).rejects.toMatchObject({ code: "MB049" });
    expect(await row(d.id)).toMatchObject({
      status: "draft",
      promised_at: null,
    });
    expect(await lines(d.id)).toEqual([]);
  });

  it("is never moved by a correction, even with what it corrects", async () => {
    const d = await received();
    await estimate(d.id, "now() + interval '2 days'");
    const before = await row(d.id);
    for (const set of [
      "promised_at = now() + interval '3 days'",
      "promised_at = now() + interval '3 days', reported = 'Otro ruido.'",
    ])
      expect(
        await as(
          "app_user",
          ctx("admin", { "app.correcting": "on" }),
          `UPDATE receptions SET ${set} WHERE id = $1 RETURNING id`,
          [d.id],
        ),
      ).toBe("MB049");
    expect(await row(d.id)).toEqual(before);
    expect(await lines(d.id)).toHaveLength(1);
  });

  it("is a line in Equipo's Historial, without the date", async () => {
    const d = await received();
    await estimate(d.id, "now() + interval '2 days'", "admin");
    const events = await owner.query(
      "SELECT action, actor_id, detail FROM membership_events WHERE reception_id = $1 AND action = 'reception.estimated'",
      [d.id],
    );
    expect(events.rows).toEqual([
      {
        action: "reception.estimated",
        actor_id: shop.ctx.admin.profileId,
        detail: null,
      },
    ]);
  });

  it("every member reads the lines, written only by the database", async () => {
    const d = await received();
    await estimate(d.id, "now() + interval '2 days'");
    const read = await as(
      "app_user",
      ctx("mechanic"),
      "SELECT reception_id FROM reception_estimates WHERE reception_id = $1",
      [d.id],
    );
    expect(read).toHaveLength(1);
    expect(
      await as(
        "app_user",
        ctx("owner"),
        "INSERT INTO reception_estimates (shop_id, reception_id, estimated_at) VALUES ($1, $2, now() + interval '1 day')",
        [shop.shopId, d.id],
      ),
    ).toBe("42501");
  });
});

describe("the migration (20270106100000_estimated_date_link_acceptance)", () => {
  const MIGRATION = readFileSync(
    "prisma/migrations/20270106100000_estimated_date_link_acceptance/migration.sql",
    "utf8",
  );
  it("keeps each received reception's date as its estimated date, by who received it, then each correction of it as a line", async () => {
    const c = await owner.connect();
    try {
      await c.query("BEGIN");
      await c.query("CREATE SCHEMA scratch_estimates");
      await c.query("SET LOCAL search_path = scratch_estimates");
      await c.query(`CREATE TABLE shops (id uuid PRIMARY KEY, phone text)`);
      await c.query(`CREATE TABLE receptions (
        id uuid, shop_id uuid, status text, promised_at timestamptz, accepted_via text, accepted_by text,
        accepted_staff_id uuid, accepted_at timestamptz, terms_version text, terms_text text, customer_snapshot jsonb,
        received_at timestamptz, UNIQUE (shop_id, id),
        CONSTRAINT receptions_acceptance CHECK (true), CONSTRAINT receptions_terms_version CHECK (true))`);
      await c.query(`CREATE TABLE reception_corrections (
        id uuid DEFAULT gen_random_uuid(), shop_id uuid, reception_id uuid, actor_id uuid, part text, before jsonb,
        after jsonb, created_at timestamptz, CONSTRAINT reception_corrections_part CHECK (true))`);
      const S = "00000000-0000-4000-8000-000000000001";
      const [staff, fixer, later] = [2, 3, 4].map(
        (n) => `00000000-0000-4000-8000-00000000000${n}`,
      );
      const id = (n: number) => `00000000-0000-4000-8000-0000000001${n}0`;
      await c.query("INSERT INTO shops VALUES ($1, '2222-3333')", [S]);
      const COUNTER = `'counter', 'Ana Ñ', '${staff}', '2026-12-01T15:00Z', '1.0', 'Texto', '{}'`;
      await c.query(
        `INSERT INTO receptions VALUES
          ($2, $1, 'received', '2026-12-05T15:00Z', ${COUNTER}, '2026-12-01T15:00Z'),
          ($3, $1, 'received', '2026-12-09T15:00Z', ${COUNTER}, '2026-12-01T15:00Z'),
          ($4, $1, 'voided', NULL, ${COUNTER}, '2026-12-01T15:00Z'),
          ($5, $1, 'draft', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL)`,
        [S, id(1), id(2), id(3), id(4)],
      );
      const promise = (from: string, to: string) => [
        JSON.stringify({ promised_at: from }),
        JSON.stringify({ promised_at: to }),
      ];
      await c.query(
        `INSERT INTO reception_corrections (shop_id, reception_id, actor_id, part, before, after, created_at) VALUES
          ($1, $2, $3, 'promise', $5, $6, '2026-12-02T15:00Z'),
          ($1, $2, $4, 'promise', $7, $8, '2026-12-03T15:00Z'),
          ($1, $2, $3, 'reported', '{}', '{}', '2026-12-02T15:00Z')`,
        [
          S,
          id(2),
          fixer,
          later,
          ...promise("2026-12-05T15:00:00+00:00", "2026-12-07T15:00:00+00:00"),
          ...promise("2026-12-07T15:00:00+00:00", "2026-12-09T15:00:00+00:00"),
        ],
      );
      await c.query(MIGRATION);
      const { rows } = await c.query(
        "SELECT reception_id, actor_id, created_at, estimated_at FROM reception_estimates ORDER BY reception_id, created_at",
      );
      const at = (s: string) => new Date(s);
      expect(rows).toEqual([
        {
          reception_id: id(1),
          actor_id: staff,
          created_at: at("2026-12-01T15:00Z"),
          estimated_at: at("2026-12-05T15:00Z"),
        },
        {
          reception_id: id(2),
          actor_id: staff,
          created_at: at("2026-12-01T15:00Z"),
          estimated_at: at("2026-12-05T15:00Z"),
        },
        {
          reception_id: id(2),
          actor_id: fixer,
          created_at: at("2026-12-02T15:00Z"),
          estimated_at: at("2026-12-07T15:00Z"),
        },
        {
          reception_id: id(2),
          actor_id: later,
          created_at: at("2026-12-03T15:00Z"),
          estimated_at: at("2026-12-09T15:00Z"),
        },
      ]);
      expect(
        (await c.query("SELECT part FROM reception_corrections")).rows,
      ).toEqual([{ part: "reported" }]);
      expect(
        (
          await c.query(
            "SELECT conname, convalidated FROM pg_constraint WHERE conname = 'receptions_acceptance' AND connamespace = 'scratch_estimates'::regnamespace",
          )
        ).rows,
      ).toEqual([{ conname: "receptions_acceptance", convalidated: true }]);
      await c.query("SAVEPOINT part");
      await expect(
        c.query(
          "INSERT INTO reception_corrections (shop_id, reception_id, part, before, after) VALUES ($1, $2, 'promise', '{}', '{}')",
          [S, id(1)],
        ),
      ).rejects.toMatchObject({ code: "23514" });
    } finally {
      await rollback(c);
    }
  });
});
