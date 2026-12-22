import { randomInt, randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { as } from "./support/contexts";
import { teamShop } from "./support/team";
import { rollback } from "./support/rollback";
import { receiveAsOwner } from "../support/received";

// The customers table's own rules, whoever writes (docs/f2.md, "The data model").

const owner = new pg.Pool({ connectionString: process.env.DIRECT_URL });
let shop: Awaited<ReturnType<typeof teamShop>>;
let other: Awaited<ReturnType<typeof teamShop>>;
beforeAll(async () => {
  shop = await teamShop("clientes");
  other = await teamShop("clientes vecino");
});
afterAll(async () => {
  await shop.cleanUp();
  await other.cleanUp();
  await owner.query(
    "DELETE FROM vehicle_catalog_misses WHERE make_other = 'Marca Rara'",
  );
  await owner.end();
});

const mobile = () => `8${String(randomInt(10_000_000)).padStart(7, "0")}`;
const fisica = () => `1${String(randomInt(100_000_000)).padStart(8, "0")}`;
const juridica = () => `3101${String(randomInt(1_000_000)).padStart(6, "0")}`;

type Row = Record<string, unknown>;
// One customer written as the database's owner: the rules hold for that connection too.
async function insert(fields: Row, shopId = shop.shopId) {
  const row: Row = {
    shop_id: shopId,
    kind: "person",
    name: "Begoña Núñez",
    phone: mobile(),
    ...fields,
  };
  const cols = Object.keys(row);
  const { rows } = await owner.query(
    `INSERT INTO customers (${cols.join(", ")}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(", ")}) RETURNING *`,
    Object.values(row),
  );
  return rows[0] as Row;
}
const refusal = (p: Promise<unknown>) =>
  p.then(
    () => "accepted",
    (e: { code?: string; constraint?: string }) =>
      [e.code, e.constraint].filter(Boolean).join(" "),
  );

describe("what a customer row may hold", () => {
  it.each([
    ["an empty name", { name: "" }, "23514 customers_name"],
    ["a name with spaces around", { name: " Ana " }, "23514 customers_name"],
    ["a name past 120", { name: "Ñ".repeat(121) }, "23514 customers_name"],
    ["no phone", { phone: null }, "23514 customers_erased"],
    ["a phone that is no phone", { phone: "abc" }, "23514 customers_phone"],
    [
      "an address without @",
      { email: "ana.example.com" },
      "23514 customers_email",
    ],
    [
      "an address past 254",
      { email: `${"a".repeat(250)}@x.cr` },
      "23514 customers_email",
    ],
    [
      "an id type without its number",
      { id_type: "cedula_fisica" },
      "23514 customers_id_pair",
    ],
    [
      "a number without its type",
      { id_number: "102340567" },
      "23514 customers_id_pair",
    ],
    [
      "a física of eight digits",
      { id_type: "cedula_fisica", id_number: "10234056" },
      "23514 customers_id_number",
    ],
    [
      "a DIMEX of ten digits",
      { id_type: "dimex", id_number: "1558123456" },
      "23514 customers_id_number",
    ],
    [
      "a passport of two characters",
      { id_type: "passport", id_number: "AB" },
      "23514 customers_id_number",
    ],
    [
      "a person with a cédula jurídica",
      { id_type: "cedula_juridica", id_number: juridica() },
      "23514 customers_company_id",
    ],
    [
      "a company without a cédula jurídica",
      { kind: "company" },
      "23514 customers_company_id",
    ],
    [
      "a company with a física",
      { kind: "company", id_type: "cedula_fisica", id_number: fisica() },
      "23514 customers_company_id",
    ],
    [
      "a person with a contact",
      { contact_name: "Toño" },
      "23514 customers_contact",
    ],
    [
      "a contact phone that is no phone",
      {
        kind: "company",
        id_type: "cedula_juridica",
        id_number: juridica(),
        contact_phone: "12",
      },
      "23514 customers_contact_phone",
    ],
    [
      "a contact name past 120",
      {
        kind: "company",
        id_type: "cedula_juridica",
        id_number: juridica(),
        contact_name: "Ñ".repeat(121),
      },
      "23514 customers_contact",
    ],
    ["notes past 500", { notes: "ñ".repeat(501) }, "23514 customers_notes"],
    ["empty notes", { notes: "" }, "23514 customers_notes"],
    [
      "an erased row that still has a name",
      { erased_at: new Date() },
      "23514 customers_erased",
    ],
  ] as [string, Row, string][])("refuses %s", async (_, fields, expected) => {
    expect(await refusal(insert(fields))).toBe(expected);
  });

  it("takes the longest name, notes and address it allows", async () => {
    const r = await insert({
      name: "Ñ".repeat(120),
      notes: "ñ".repeat(500),
      email: `${"a".repeat(248)}@x.cr`,
    });
    expect(r.id).toBeTruthy();
  });

  it("a company takes its cédula jurídica and a contact", async () => {
    const r = await insert({
      kind: "company",
      name: "Transportes Ñandú del Valle S.A.",
      id_type: "cedula_juridica",
      id_number: juridica(),
      contact_name: "Toño Ibáñez",
      contact_phone: "2222-3333",
    });
    expect(r.contact_phone).toBe("+50622223333");
  });

  it("the database normalizes what it is given: phone, identification and address", async () => {
    const local = mobile();
    const r = await insert({
      phone: `${local.slice(0, 4)}-${local.slice(4)}`,
      id_type: "cedula_fisica",
      id_number: "1-234-567".replace("234", String(randomInt(1000, 9999))),
      email: "  Ana.Nunez@Example.COM ",
    });
    expect(r.phone).toBe(`+506${local}`);
    expect(r.id_number).toMatch(/^1[0-9]{8}$/);
    expect(r.email).toBe("ana.nunez@example.com");
    expect(r.has_whatsapp).toBe(true);
  });
});

describe("a phone's line and WhatsApp (F2-D2)", () => {
  const landline = () => `2${String(randomInt(10_000_000)).padStart(7, "0")}`;

  it.each([
    ["a fixed line", "2", "landline"],
    ["an IP fixed line", "4", "landline"],
    ["a mobile from 5", "5", "mobile"],
    ["a mobile from 6", "6", "mobile"],
    ["a mobile from 7", "7", "mobile"],
    ["a mobile from 8", "8", "mobile"],
  ])("%s is told by its first digit", async (_, first, line) => {
    const r = await insert({
      phone: `${first}${String(randomInt(10_000_000)).padStart(7, "0")}`,
      phone_line: line === "mobile" ? "landline" : "mobile",
    });
    expect(r.phone_line).toBe(line);
  });

  it("another country's number cannot be told", async () => {
    const r = await insert({
      phone: `+1 305 ${String(randomInt(10_000_000)).padStart(7, "0")}`,
    });
    expect(r.phone_line).toBe("unknown");
    expect(r.has_whatsapp).toBe(true);
  });

  it("a mobile always offers WhatsApp, whatever the write says", async () => {
    const r = await insert({ phone: mobile(), has_whatsapp: false });
    expect(r.has_whatsapp).toBe(true);
  });

  it("a landline offers WhatsApp by its mark, and changing its number to a mobile offers it", async () => {
    const without = await insert({ phone: landline() });
    const withIt = await insert({ phone: landline(), landline_whatsapp: true });
    expect([without.has_whatsapp, withIt.has_whatsapp]).toEqual([false, true]);
    const { rows } = await owner.query(
      "UPDATE customers SET phone = $2 WHERE id = $1 RETURNING phone_line, has_whatsapp",
      [without.id, mobile()],
    );
    expect(rows[0]).toEqual({ phone_line: "mobile", has_whatsapp: true });
  });

  // F2-J2: «Este fijo tiene WhatsApp» is a landline's own mark; a mobile's WhatsApp never becomes one.
  const line = (id: unknown, set: string, params: unknown[] = []) =>
    owner
      .query(
        `UPDATE customers SET ${set} WHERE id = $1 RETURNING phone_line, has_whatsapp, landline_whatsapp`,
        [id, ...params],
      )
      .then((r) => r.rows[0]);

  it("a mobile changed to a landline offers no WhatsApp, whatever its WhatsApp was, unless the write marks it", async () => {
    const quiet = await insert({ phone: mobile() });
    expect(quiet.landline_whatsapp).toBe(false);
    expect(await line(quiet.id, "phone = $2", [landline()])).toEqual({
      phone_line: "landline",
      has_whatsapp: false,
      landline_whatsapp: false,
    });
    // The form's old value sent again with the new number (Guillermo's case) is no mark.
    const stale = await insert({ phone: mobile() });
    expect(
      await line(stale.id, "phone = $2, has_whatsapp = true", [landline()]),
    ).toMatchObject({ has_whatsapp: false, landline_whatsapp: false });
    const marked = await insert({ phone: mobile() });
    expect(
      await line(marked.id, "phone = $2, landline_whatsapp = true", [
        landline(),
      ]),
    ).toEqual({
      phone_line: "landline",
      has_whatsapp: true,
      landline_whatsapp: true,
    });
  });

  it("the mark lives on a landline only: a mobile drops it, and back to a landline it is gone", async () => {
    const r = await insert({ phone: landline(), landline_whatsapp: true });
    expect(r).toMatchObject({ has_whatsapp: true, landline_whatsapp: true });
    expect(
      await line(r.id, "phone = $2, landline_whatsapp = true", [mobile()]),
    ).toEqual({
      phone_line: "mobile",
      has_whatsapp: true,
      landline_whatsapp: false,
    });
    expect(await line(r.id, "phone = $2", [landline()])).toMatchObject({
      has_whatsapp: false,
      landline_whatsapp: false,
    });
    // Marked and unmarked on its own, the landline kept.
    expect(await line(r.id, "landline_whatsapp = true")).toMatchObject({
      has_whatsapp: true,
    });
    expect(await line(r.id, "landline_whatsapp = false")).toMatchObject({
      has_whatsapp: false,
    });
    // WhatsApp itself is the database's, from the line and the mark: a write of it is no mark (F2-J3's contract).
    expect(await line(r.id, "has_whatsapp = true")).toMatchObject({
      has_whatsapp: false,
      landline_whatsapp: false,
    });
    expect(
      await insert({ phone: landline(), has_whatsapp: true }),
    ).toMatchObject({ has_whatsapp: false, landline_whatsapp: false });
  });

  it("the app writes a landline's mark, never WhatsApp itself", async () => {
    const ctx = { person: shop.ctx.owner.profileId, shop: shop.shopId };
    expect(
      await as(
        "app_user",
        ctx,
        "INSERT INTO customers (shop_id, kind, name, phone, has_whatsapp) VALUES ($1, 'person', 'Ana Ñ Fijo', $2, true) RETURNING id",
        [shop.shopId, landline()],
      ),
    ).toBe("42501");
    expect(
      await as(
        "app_user",
        ctx,
        "INSERT INTO customers (shop_id, kind, name, phone, landline_whatsapp) VALUES ($1, 'person', 'Ana Ñ Fijo', $2, true) RETURNING has_whatsapp",
        [shop.shopId, landline()],
      ),
    ).toEqual([{ has_whatsapp: true }]);
    const r = await insert({ phone: landline() });
    expect(
      await as(
        "app_user",
        ctx,
        "UPDATE customers SET has_whatsapp = true WHERE id = $1 RETURNING id",
        [r.id],
      ),
    ).toBe("42501");
  });

  it("the trail names WhatsApp only as a landline's own choice", async () => {
    const r = await insert({ phone: landline() });
    await owner.query(
      "UPDATE customers SET landline_whatsapp = true WHERE id = $1",
      [r.id],
    );
    await owner.query("UPDATE customers SET phone = $2 WHERE id = $1", [
      r.id,
      mobile(),
    ]);
    await owner.query(
      "UPDATE customers SET phone = $2, landline_whatsapp = false WHERE id = $1",
      [r.id, landline()],
    );
    const { rows } = await owner.query(
      "SELECT detail FROM customer_events WHERE customer_id = $1 AND action = 'customer.updated' ORDER BY seq",
      [r.id],
    );
    expect(rows.map((e) => e.detail)).toEqual([
      "has_whatsapp",
      "phone",
      "phone",
    ]);
  });

  it.each([
    [
      "a line that is not the phone's",
      { phone_line: "landline", landline_whatsapp: true },
      "23514 customers_phone_line",
    ],
    [
      "a mobile without WhatsApp",
      { has_whatsapp: false },
      "23514 customers_whatsapp_line",
    ],
    [
      "a mobile marked as a landline with WhatsApp",
      { landline_whatsapp: true },
      "23514 customers_landline_whatsapp",
    ],
    [
      "a landline's WhatsApp without its mark",
      {
        phone: `+506${landline()}`,
        phone_line: "landline",
        has_whatsapp: true,
      },
      "23514 customers_landline_whatsapp",
    ],
  ] as [string, Row, string][])(
    "the checks refuse %s, even with the guard off",
    async (_, fields, expected) => {
      const c = await owner.connect();
      try {
        await c.query("BEGIN");
        await c.query("ALTER TABLE customers DISABLE TRIGGER customers_guard");
        const row: Row = {
          shop_id: shop.shopId,
          kind: "person",
          name: "Sin guardia",
          phone: `+506${mobile()}`,
          phone_line: "mobile",
          has_whatsapp: true,
          search_name: "sin guardia",
          ...fields,
        };
        const cols = Object.keys(row);
        expect(
          await refusal(
            c.query(
              `INSERT INTO customers (${cols.join(", ")}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(", ")})`,
              Object.values(row),
            ),
          ),
        ).toBe(expected);
      } finally {
        await rollback(c);
      }
    },
  );
});

describe("one customer per phone and per identification in a shop (R2)", () => {
  it("a second customer with the same phone is refused, however it is written", async () => {
    const local = mobile();
    await insert({ phone: local });
    expect(
      await refusal(
        insert({ phone: `+506 ${local.slice(0, 4)} ${local.slice(4)}` }),
      ),
    ).toBe("23505 customers_shop_id_phone_key");
  });

  it("another shop may have the same phone", async () => {
    const local = mobile();
    await insert({ phone: local });
    expect(await refusal(insert({ phone: local }, other.shopId))).toBe(
      "accepted",
    );
  });

  it("a second customer with the same identification is refused", async () => {
    const id = fisica();
    await insert({ id_type: "cedula_fisica", id_number: id });
    expect(
      await refusal(insert({ id_type: "cedula_fisica", id_number: id })),
    ).toBe("23505 customers_shop_id_id_type_id_number_key");
  });

  it("an erased customer's phone and identification are free again", async () => {
    const local = mobile();
    const id = fisica();
    const gone = await insert({
      phone: local,
      id_type: "cedula_fisica",
      id_number: id,
    });
    await owner.query("UPDATE customers SET erased_at = now() WHERE id = $1", [
      gone.id,
    ]);
    expect(
      await refusal(
        insert({ phone: local, id_type: "cedula_fisica", id_number: id }),
      ),
    ).toBe("accepted");
  });
});

describe("an erased customer", () => {
  it("keeps only its id, shop, kind and dates", async () => {
    const r = await insert({
      email: "borrar@example.com",
      id_type: "cedula_fisica",
      id_number: fisica(),
      notes: "Prefiere que lo llamen",
      has_whatsapp: true,
    });
    const { rows } = await owner.query(
      "UPDATE customers SET erased_at = now() WHERE id = $1 RETURNING *",
      [r.id],
    );
    expect(rows[0]).toMatchObject({
      name: null,
      phone: null,
      has_whatsapp: false,
      email: null,
      id_type: null,
      id_number: null,
      contact_name: null,
      contact_phone: null,
      notes: null,
      phone_line: null,
    });
    expect(rows[0].erased_at).toBeTruthy();
  });

  it("never changes again, nor comes back", async () => {
    const r = await insert({});
    await owner.query("UPDATE customers SET erased_at = now() WHERE id = $1", [
      r.id,
    ]);
    expect(
      await refusal(
        owner.query("UPDATE customers SET name = 'Otra' WHERE id = $1", [r.id]),
      ),
    ).toBe("MB029");
    expect(
      await refusal(
        owner.query("UPDATE customers SET erased_at = NULL WHERE id = $1", [
          r.id,
        ]),
      ),
    ).toBe("MB029");
  });
});

describe("the database's clock and the trail", () => {
  it("dates a change itself, whatever the write says", async () => {
    const r = await insert({});
    const { rows } = await owner.query(
      "UPDATE customers SET name = 'Begoña N.', updated_at = '2000-01-01' WHERE id = $1 RETURNING updated_at, now() AS now",
      [r.id],
    );
    expect(rows[0].updated_at).toEqual(rows[0].now);
  });

  it("records who created, changed and erased a customer: field names, never values", async () => {
    const owners = shop.ctx.owner;
    const made = await as(
      "app_user",
      { person: owners.profileId, shop: shop.shopId },
      `INSERT INTO customers (shop_id, kind, name, phone) VALUES ($1, 'person', 'Íñigo Valor', $2) RETURNING id`,
      [shop.shopId, mobile()],
    );
    const id = (made as Row[])[0].id;
    await as(
      "app_user",
      { person: owners.profileId, shop: shop.shopId },
      "UPDATE customers SET name = 'Íñigo Valor Peña', notes = 'Llamar tarde' WHERE id = $1",
      [id],
    );
    await as(
      "app_user",
      { person: owners.profileId, shop: shop.shopId },
      "UPDATE customers SET erased_at = now() WHERE id = $1",
      [id],
    );
    const { rows } = await owner.query(
      "SELECT action, actor_id, detail FROM customer_events WHERE customer_id = $1 ORDER BY seq",
      [id],
    );
    expect(rows).toEqual([
      { action: "customer.created", actor_id: owners.profileId, detail: null },
      {
        action: "customer.updated",
        actor_id: owners.profileId,
        detail: "name,notes",
      },
      { action: "customer.erased", actor_id: owners.profileId, detail: null },
    ]);
  });
});

describe("erasing a customer clears every copy of their personal data (amendment 3)", () => {
  it("no text the shop's tables hold still carries any of it", async () => {
    const token = randomUUID().slice(0, 8);
    const phone = mobile();
    const contactPhone = mobile();
    const id = juridica();
    const ctx = { person: shop.ctx.owner.profileId, shop: shop.shopId };
    const made = (await as(
      "app_user",
      ctx,
      `INSERT INTO customers (shop_id, kind, name, phone, email, id_type, id_number, contact_name, contact_phone, notes)
       VALUES ($1, 'company', $2, $3, $4, 'cedula_juridica', $5, $6, $7, $8) RETURNING id`,
      [
        shop.shopId,
        `Ñandú ${token} S.A.`,
        phone,
        `${token}@example.com`,
        id,
        `Contacto ${token}`,
        contactPhone,
        `Nota ${token}`,
      ],
    )) as Row[];
    const customer = made[0].id;
    const next = (await as(
      "app_user",
      ctx,
      "INSERT INTO customers (shop_id, kind, name, phone) VALUES ($1, 'person', 'Dueña Siguiente', $2) RETURNING id",
      [shop.shopId, mobile()],
    )) as Row[];
    const vehicle = (await as(
      "app_user",
      ctx,
      `INSERT INTO vehicles (shop_id, customer_id, plate, make_other, model_other, type) VALUES ($1, $2, $3, 'Marca Rara', 'Modelo Raro', 'automobile') RETURNING id`,
      [shop.shopId, customer, `ZZ${randomInt(100_000)}`],
    )) as Row[];
    const second = (await as(
      "app_user",
      ctx,
      "INSERT INTO vehicles (shop_id, customer_id, plate, type) VALUES ($1, $2, $3, 'automobile') RETURNING id",
      [shop.shopId, customer, `ZY${randomInt(100_000)}`],
    )) as Row[];
    // A received reception, with who brought it and its copy of the name, and a draft still open.
    for (const car of [vehicle[0].id, second[0].id]) {
      const [started] = (await as(
        "app_user",
        ctx,
        "INSERT INTO receptions (shop_id, vehicle_id) VALUES ($1, $2) RETURNING id",
        [shop.shopId, car],
      )) as Row[];
      expect(
        await as(
          "app_user",
          ctx,
          "UPDATE receptions SET brought_by_name = $2, brought_by_phone = $3 WHERE id = $1 RETURNING id",
          [started.id, `Trae ${token}`, contactPhone],
        ),
      ).toHaveLength(1);
    }
    const received = await receiveAsOwner(
      owner,
      "vehicle_id = $1",
      [vehicle[0].id],
      {
        set: "damages = '[]'",
        returning: "customer_snapshot",
      },
    );
    expect(received.rows[0].customer_snapshot.name).toContain(token);
    await as("app_user", ctx, "UPDATE customers SET notes = $2 WHERE id = $1", [
      customer,
      `Otra nota ${token}`,
    ]);
    await as(
      "app_user",
      ctx,
      "UPDATE vehicles SET customer_id = $2 WHERE id = $1",
      [vehicle[0].id, next[0].id],
    );
    expect(
      await as(
        "app_user",
        ctx,
        "UPDATE customers SET erased_at = now() WHERE id = $1 RETURNING id",
        [customer],
      ),
    ).toHaveLength(1);

    // Every text column of every table, receptions' copies too (docs/f2.md, R16).
    const { rows: columns } = await owner.query(
      `SELECT table_schema AS s, table_name AS t, column_name AS c
       FROM information_schema.columns
       WHERE table_schema IN ('public', 'app')
         AND data_type IN ('text', 'character varying', 'character', 'jsonb', 'json', 'ARRAY')`,
    );
    const marks = [token, phone, contactPhone, id];
    const found: string[] = [];
    for (const { s, t, c } of columns) {
      const { rows } = await owner.query(
        `SELECT count(*)::int AS n FROM "${s}"."${t}" WHERE "${c}"::text LIKE ANY ($1)`,
        [marks.map((m) => `%${m}%`)],
      );
      if (rows[0].n > 0) found.push(`${s}.${t}.${c}`);
    }
    expect(found).toEqual([]);
  });
});
