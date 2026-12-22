import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ZodError } from "zod";
import { createCustomer } from "@/server/modules/customers/customers";
import { ID_CHECKS_PER_HOUR } from "@/server/modules/customers/id-checks";
import { searchCustomers } from "@/server/modules/customers/search";
import { createVehicle } from "@/server/modules/customers/vehicles";
import type { Role } from "@/shared/permissions";
import { eraseCustomer } from "./support/erase";
import { as, owner } from "./support/contexts";
import { teamShop } from "./support/team";

// R11's search (docs/f2.md): the database ranks, inside the current shop, and R12 holds the phone.

const ROLES: Role[] = ["owner", "admin", "reception", "mechanic"];
let shop: Awaited<ReturnType<typeof teamShop>>;
let other: Awaited<ReturnType<typeof teamShop>>;
const who: Record<string, string> = {};

async function person(
  key: string,
  name: string,
  phone: string,
  vehicles: Record<string, unknown>[] = [],
  at = shop,
) {
  const { id } = await createCustomer(at.ctx.owner, {
    kind: "person",
    name,
    phone,
  });
  for (const v of vehicles)
    await createVehicle(at.ctx.owner, {
      customerId: id,
      plate: "",
      type: "automobile",
      ...v,
    });
  who[key] = id;
  return id;
}

const names = (hits: { name: string | null }[]) => hits.map((h) => h.name);
// Sent by Enter or «Buscar» unless the test types it (F2-F3).
const find = async (
  query: string,
  role: Role = "owner",
  at = shop,
  byId = true,
) => (await searchCustomers(at.ctx[role], { query, byId })).hits;
const sql = (role: Role, query: string, byPhone = true, byId = true) =>
  as(
    "app_user",
    { person: shop.ctx[role].profileId, shop: shop.shopId },
    "SELECT name, matched FROM app.search_customers($1, $2, $3)",
    [query, byPhone, byId],
  );

beforeAll(async () => {
  shop = await teamShop("Búsqueda");
  other = await teamShop("Búsqueda vecina");
  await person("begona", "Begoña Núñez Rojas", "8812-4471", [
    {
      plate: "BÑR-482",
      type: "suv",
      makeId: "hyundai",
      modelId: "hyundai-tucson",
    },
  ]);
  await person("nunes", "Alberto Nunes", "2290-1111");
  await person("exact", "Ximena Quesada", "2290-2222", [{ plate: "8812" }]);
  await person("prefix", "Pedro Cordero", "2290-3333", [{ plate: "881290" }]);
  await person("phone", "Rafael Ugalde", "6044-8812");
  await person("ends88", "Olga Pérez", "2290-1288");
  await person("platename", "Laura Mena", "2290-4444", [{ plate: "ROJAS1" }]);
  await person("car", "Luis Vargas", "2290-5555", [
    { plate: "LV2020", makeOther: "Rojas Motors" },
  ]);
  await person("toyota", "Mauricio Solano", "2290-6666", [
    {
      plate: "742311",
      type: "pickup",
      makeId: "toyota",
      modelId: "toyota-hilux",
    },
  ]);
  await person("n", "Marta Chaves", "2290-7777", [{ plate: "BNR 777" }]);
  const gone = await person("erased", "Esteban Borrado", "2290-8888", [
    { plate: "BORR01" },
  ]);
  await eraseCustomer(shop.ctx.owner, gone);
  for (let i = 1; i <= 25; i++)
    await person(
      `z${i}`,
      `Zúñiga Cliente ${i}`,
      `7000-${String(i).padStart(4, "0")}`,
    );
  await person("neighbour", "Begoña Núñez Rojas", "8812-9999", [], other);
  // An identification, whole (F2-F2): the owner's search in a vehicle's form finds by it.
  for (const [key, at, kind, name, phone, idType, idNumber] of [
    [
      "fisica",
      shop,
      "person",
      "Irene Solís",
      "2290-9191",
      "cedula_fisica",
      "1-0234-0567",
    ],
    [
      "juridica",
      shop,
      "company",
      "Transportes Ñ S.A.",
      "2290-9292",
      "cedula_juridica",
      "3-101-123456",
    ],
    [
      "pasaporte",
      shop,
      "person",
      "Paula Viajera",
      "2290-9494",
      "passport",
      "XK48213",
    ],
    [
      "twin",
      other,
      "person",
      "Irene Vecina",
      "2290-9393",
      "cedula_fisica",
      "102340567",
    ],
  ] as const) {
    const { id } = await createCustomer(at.ctx.owner, {
      kind,
      name,
      phone,
      idType,
      idNumber,
    });
    who[key] = id;
  }
});
afterAll(async () => {
  await shop.cleanUp();
  await other.cleanUp();
});

describe("the proposal's cases", () => {
  it("nunez finds Begoña Núñez Rojas first, then a name a letter off", async () => {
    expect(names(await find("nunez"))).toEqual([
      "Begoña Núñez Rojas",
      "Alberto Nunes",
    ]);
  });

  it("Bego finds Begoña by the start of her name", async () => {
    expect(await find("Bego")).toEqual([
      expect.objectContaining({ customerId: who.begona, matched: "name" }),
    ]);
  });

  it("8812: the exact plate, then the plate starting so, then the phone ending so; never a phone starting so", async () => {
    expect(await find("8812")).toEqual([
      expect.objectContaining({
        customerId: who.exact,
        matched: "plate",
        plate: "8812",
      }),
      expect.objectContaining({
        customerId: who.prefix,
        matched: "plate",
        plate: "881290",
      }),
      expect.objectContaining({
        customerId: who.phone,
        matched: "phone",
        vehicleId: null,
      }),
    ]);
  });

  it("bnr482 finds BÑR-482, and an Ñ typed finds a plate stored with N", async () => {
    expect(await find("bnr482")).toEqual([
      expect.objectContaining({
        customerId: who.begona,
        matched: "plate",
        plate: "BÑR482",
      }),
    ]);
    expect(await find("bñr-777")).toEqual([
      expect.objectContaining({
        customerId: who.n,
        matched: "plate",
        plate: "BNR777",
      }),
    ]);
  });

  it("Toyta finds the owner of a Toyota", async () => {
    expect(await find("Toyta")).toEqual([
      expect.objectContaining({
        customerId: who.toyota,
        matched: "vehicle",
        plate: "742311",
      }),
    ]);
  });
});

describe("the order and the limits", () => {
  it("rojas: a plate starting so, then the name, then the vehicle", async () => {
    expect((await find("rojas")).map((h) => [h.customerId, h.matched])).toEqual(
      [
        [who.platename, "plate"],
        [who.begona, "name"],
        [who.car, "vehicle"],
      ],
    );
  });

  it("under 3 characters only starts match: a plate's, a name word's or a vehicle word's, never a phone's", async () => {
    expect(names(await find("88"))).toEqual([
      "Pedro Cordero",
      "Ximena Quesada",
    ]);
    expect(names(await find("nu"))).toEqual([
      "Alberto Nunes",
      "Begoña Núñez Rojas",
    ]);
    expect(await find("to")).toEqual([
      expect.objectContaining({ customerId: who.toyota, matched: "vehicle" }),
    ]);
    expect(await find("ez")).toEqual([]);
  });

  it("returns 20 at most", async () => {
    expect(await find("zuniga")).toHaveLength(20);
  });

  it("leaves an erased customer out, by plate and by phone", async () => {
    expect(await find("BORR01")).toEqual([]);
    expect(await find("2290-8888")).toEqual([]);
  });

  it("a query of separators only finds nothing", async () => {
    expect(await find("-")).toEqual([]);
    expect(await find(" . ")).toEqual([]);
  });

  it("a NUL in the query is no character: the database's text takes none (F2-G2)", async () => {
    expect(names(await find("Be\0go"))).toEqual(["Begoña Núñez Rojas"]);
    await expect(find("\0")).rejects.toBeInstanceOf(ZodError);
  });

  it("the server takes 1 to 120 characters; the database refuses more", async () => {
    await expect(find("   ")).rejects.toBeInstanceOf(ZodError);
    await expect(find("a".repeat(121))).rejects.toBeInstanceOf(ZodError);
    expect(await find(` ${"a".repeat(120)} `)).toEqual([]);
    expect(await sql("owner", "a".repeat(121))).toBe("MB012");
  });
});

describe("R12: the phone only for the roles that see contacts", () => {
  it.each(ROLES)("%s finds by name and by plate", async (role) => {
    expect(names(await find("Bego", role))).toEqual(["Begoña Núñez Rojas"]);
    expect(names(await find("881290", role))).toEqual(["Pedro Cordero"]);
  });

  it.each(["owner", "admin", "reception"] as Role[])(
    "%s finds by the phone's ending",
    async (role) => {
      expect(names(await find("6044-8812", role))).toEqual(["Rafael Ugalde"]);
      expect(names(await find("00506 6044 8812", role))).toEqual([
        "Rafael Ugalde",
      ]);
    },
  );

  it("a mechanic never finds by phone, through the server or by SQL", async () => {
    expect(await find("6044-8812", "mechanic")).toEqual([]);
    expect(names(await find("8812", "mechanic"))).toEqual([
      "Ximena Quesada",
      "Pedro Cordero",
    ]);
    expect(await sql("mechanic", "60448812")).toEqual([]);
    expect(await sql("reception", "60448812")).toEqual([
      { name: "Rafael Ugalde", matched: "phone" },
    ]);
    expect(await sql("owner", "60448812", false)).toEqual([]);
  });
});

describe("an identification, whole, for the roles that see contacts (F2-F2)", () => {
  it.each(["1-0234-0567", "1-234-567", "102340567", " 1 0234 0567 "])(
    "%s finds the person whose cédula it is",
    async (query) => {
      expect(await find(query)).toMatchObject([
        { customerId: who.fisica, matched: "id" },
      ]);
    },
  );

  it("only when sent by Enter or «Buscar»: typed, it matches no identification, through the server or by SQL", async () => {
    for (const role of ["owner", "admin", "reception"] as const)
      expect(names(await find("1-0234-0567", role, shop, false))).toEqual([]);
    expect(await sql("owner", "102340567", true, false)).toEqual([]);
    expect(await sql("owner", "102340567", true)).toEqual([
      { name: "Irene Solís", matched: "id" },
    ]);
    // A NULL is not a «Buscar».
    expect(await sql("owner", "102340567", true, null as never)).toEqual([]);
    // Typed, a name or a phone still finds.
    expect(names(await find("Irene", "reception", shop, false))).toEqual([
      "Irene Solís",
    ]);
    expect(names(await find("2290-9191", "reception", shop, false))).toEqual([
      "Irene Solís",
    ]);
  });

  it("main's two-argument call, during a deploy, still matches an identification", async () => {
    expect(
      await as(
        "app_user",
        { person: shop.ctx.owner.profileId, shop: shop.shopId },
        "SELECT name, matched FROM app.search_customers($1, $2)",
        ["102340567", true],
      ),
    ).toEqual([{ name: "Irene Solís", matched: "id" }]);
  });

  it("a passport: owner and administrator find it; reception does not, as it reads like a plate", async () => {
    for (const role of ["owner", "admin"] as const)
      expect(await find("XK48213", role)).toMatchObject([
        { customerId: who.pasaporte, matched: "id" },
      ]);
    expect(await find("xk-48213")).toMatchObject([
      { customerId: who.pasaporte, matched: "id" },
    ]);
    expect(await find("XK48213", "reception")).toEqual([]);
    expect(await sql("reception", "XK48213")).toEqual([]);
  });

  it("a cédula jurídica finds its company", async () => {
    expect(names(await find("3-101-123456", "reception"))).toEqual([
      "Transportes Ñ S.A.",
    ]);
  });

  it("only the whole number: a part finds no one by it", async () => {
    expect(names(await find("0234-0567"))).not.toContain("Irene Solís");
    expect(names(await find("10234056"))).not.toContain("Irene Solís");
  });

  it("never for a mechanic, through the server or by SQL", async () => {
    expect(await find("1-0234-0567", "mechanic")).toEqual([]);
    expect(await sql("mechanic", "102340567")).toEqual([]);
    expect(await sql("owner", "102340567", false)).toEqual([]);
    expect(await sql("reception", "102340567")).toEqual([
      { name: "Irene Solís", matched: "id" },
    ]);
  });

  it("only in the current shop", async () => {
    expect(
      (await find("102340567", "owner", other)).map((h) => h.customerId),
    ).toEqual([who.twin]);
  });
});

describe("reception's whole identifications are its checks: F2-E's limit holds in the search", () => {
  const counted = async () =>
    (
      await owner.query<{ n: number }>(
        "SELECT count(*)::int AS n FROM customer_id_checks WHERE shop_id = $1 AND profile_id = $2",
        [shop.shopId, shop.ctx.reception.profileId],
      )
    ).rows[0].n;
  const fill = (n: number) =>
    owner.query(
      `INSERT INTO customer_id_checks (shop_id, profile_id, id_hash, created_at)
       SELECT $1, $2, encode(sha256(convert_to(gen_random_uuid()::text, 'UTF8')), 'hex'), now() - interval '1 minute'
       FROM generate_series(1, $3)`,
      [shop.shopId, shop.ctx.reception.profileId, n],
    );
  beforeEach(async () => {
    await owner.query("DELETE FROM customer_id_checks WHERE shop_id = $1", [
      shop.shopId,
    ]);
  });

  it("a whole cédula is one check, and the same number again that day is free", async () => {
    expect(await find("1-0234-0567", "reception")).toMatchObject([
      { customerId: who.fisica, matched: "id" },
    ]);
    expect(await counted()).toBe(1);
    expect(await find("102340567", "reception")).toMatchObject([
      { customerId: who.fisica, matched: "id" },
    ]);
    expect(await counted()).toBe(1);
  });

  it("one check a number: a jurídica's 10 digits once, though a NITE has its shape; a física with its leading zero is the same number", async () => {
    expect(names(await find("3-101-123456", "reception"))).toEqual([
      "Transportes Ñ S.A.",
    ]);
    expect(await counted()).toBe(1);
    expect(await find("01-0234-0567", "reception")).toMatchObject([
      { customerId: who.fisica, matched: "id" },
    ]);
    expect(await find("0102340567", "reception")).toMatchObject([
      { customerId: who.fisica, matched: "id" },
    ]);
    expect(await counted()).toBe(2);
  });

  it("a física's short groups are completed to its 9 digits: it finds, and is one check, the same as the whole number", async () => {
    expect(await find("1-234-567", "reception")).toMatchObject([
      { customerId: who.fisica, matched: "id" },
    ]);
    expect(await counted()).toBe(1);
    for (const q of ["1 234 567", "01-0234-0567", "102340567"])
      expect(await find(q, "reception")).toMatchObject([
        { customerId: who.fisica, matched: "id" },
      ]);
    expect(await counted()).toBe(1);
  });

  it("typed, not sent, an identification is no check", async () => {
    for (const q of ["1-234-567", "102340567", "3-101-123456"])
      await find(q, "reception", shop, false);
    expect(await counted()).toBe(0);
  });

  it("only a whole number of its type's length or a física's groups: a part, a word, a plate, a passport or a phone is no check", async () => {
    for (const q of [
      "1234567",
      "XK48213",
      "10234056",
      "Bego",
      "BÑR-482",
      "6044-8812",
      "00506 6044 8812",
      "+506 6044 8812",
    ])
      await find(q, "reception");
    expect(await counted()).toBe(0);
  });

  it("past the limit the search still answers, by name and phone, and says why no identification matched", async () => {
    await fill(ID_CHECKS_PER_HOUR);
    expect(
      await searchCustomers(shop.ctx.reception, {
        query: "1-0234-0567",
        byId: true,
      }),
    ).toEqual({ hits: [], idLimited: true });
    expect(await sql("reception", "102340567")).toEqual([]);
    expect(
      await searchCustomers(shop.ctx.reception, { query: "Irene Solís" }),
    ).toMatchObject({ hits: [{ customerId: who.fisica }], idLimited: false });
    expect(await counted()).toBe(ID_CHECKS_PER_HOUR);
    expect(
      await searchCustomers(shop.ctx.owner, {
        query: "1-0234-0567",
        byId: true,
      }),
    ).toMatchObject({
      hits: [{ customerId: who.fisica, matched: "id" }],
      idLimited: false,
    });
  });

  it("past the limit, a number already checked that day still finds", async () => {
    await find("3-101-123456", "reception");
    await fill(ID_CHECKS_PER_HOUR);
    expect(
      await searchCustomers(shop.ctx.reception, {
        query: "3101123456",
        byId: true,
      }),
    ).toMatchObject({
      hits: [{ customerId: who.juridica, matched: "id" }],
      idLimited: false,
    });
  });
});

describe("isolation", () => {
  it("sees only the current shop's customers", async () => {
    expect((await find("nunez")).map((h) => h.customerId)).not.toContain(
      who.neighbour,
    );
    expect(
      (await find("nunez", "owner", other)).map((h) => h.customerId),
    ).toEqual([who.neighbour]);
  });

  it("someone who is not a member of the shop finds nothing", async () => {
    expect(
      await as(
        "app_user",
        { person: other.ctx.owner.profileId, shop: shop.shopId },
        "SELECT * FROM app.search_customers('nunez', true)",
      ),
    ).toEqual([]);
  });

  it.each([
    "app_self",
    "app_pilot",
    "app_form",
    "app_catalog",
    "app_job",
    "app_guest",
    "app_operator",
    "mechaboard_runtime",
  ])("%s may not run it", async (role) => {
    expect(
      await as(
        role,
        { person: shop.ctx.owner.profileId, shop: shop.shopId },
        "SELECT * FROM app.search_customers('nunez', true)",
      ),
    ).toBe("42501");
  });
});

describe("speed", () => {
  let big: Awaited<ReturnType<typeof teamShop>>;
  beforeAll(async () => {
    big = await teamShop("5000");
    // 5,000 customers with a vehicle each, as the database's owner writes them: the guards fill the search columns.
    await owner.query(
      `WITH c AS (
         INSERT INTO customers (shop_id, name, phone)
         SELECT $1, (ARRAY['Begoña','José','María','Ángel','Óscar','Lucía','Íñigo','Sofía'])[1 + i % 8] || ' '
                  || (ARRAY['Núñez','Rojas','Mora','Jiménez','Solís','Vargas','Chaves','Quesada','Ulate'])[1 + i % 9] || ' '
                  || (ARRAY['Araya','Brenes','Calderón','Durán','Esquivel','Fallas','Gamboa'])[1 + i % 7] || ' ' || i,
                '+5068' || lpad(i::text, 7, '0')
         FROM generate_series(1, 5000) i
         RETURNING id, phone)
       INSERT INTO vehicles (shop_id, customer_id, plate, type, make_id)
       SELECT $1, c.id, 'SP' || right(c.phone, 6), 'automobile', (ARRAY['toyota','hyundai',NULL])[1 + random(0, 2)]
       FROM c`,
      [big.shopId],
    );
    await owner.query("ANALYZE customers; ANALYZE vehicles");
  }, 120_000);
  // 5,000 rows to delete: longer than a hook's default 10 s on a busy machine.
  afterAll(() => big.cleanUp(), 60_000);

  it("answers in milliseconds at 5,000 customers", async () => {
    const queries = [
      "nunez",
      "Bego",
      "8812",
      "SP0012",
      "Toyta",
      "ro",
      "jimenez esquivel",
      "0004321",
    ];
    const times: number[] = [];
    for (let round = 0; round < 5; round++)
      for (const q of queries) {
        const t = performance.now();
        const { hits } = await searchCustomers(big.ctx.reception, { query: q });
        times.push(performance.now() - t);
        expect(hits.length).toBeLessThanOrEqual(20);
      }
    times.sort((a, b) => a - b);
    const median = times[Math.floor(times.length / 2)];
    const p95 = times[Math.floor(times.length * 0.95)];
    console.log(
      `search at 5,000 customers: median ${median.toFixed(1)} ms, p95 ${p95.toFixed(1)} ms, max ${times.at(-1)!.toFixed(1)} ms (${times.length} searches)`,
    );
    expect(p95).toBeLessThan(500);
    expect(
      names(
        (await searchCustomers(big.ctx.reception, { query: "0004321" })).hits,
      ),
    ).toEqual([expect.stringMatching(/ 4321$/)]);
  }, 120_000);
});
