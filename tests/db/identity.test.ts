import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, describe, expect, it } from "vitest";
import {
  ensureProfile,
  profileOf,
  recordSignIn,
} from "@/server/modules/people/profile";
import {
  createShopWithOwner,
  membershipsOf,
} from "@/server/modules/shops/create";
import { destinationAfterSignIn } from "@/server/auth/session";
import seed from "../../prisma/seed.json";

// Sign-in and onboarding run before any shop context: these narrow functions are all they get.
const owner = new pg.Pool({ connectionString: process.env.DIRECT_URL });
afterAll(() => owner.end());
const created: string[] = [];
afterAll(async () => {
  await owner.query("DELETE FROM shops WHERE id = ANY($1)", [created]);
  await owner.query("DELETE FROM profiles WHERE name LIKE 'Ñ prueba %'");
});

describe("creating a shop", () => {
  it("yields the shop and exactly one owner: the person who created it", async () => {
    const profileId = randomUUID();
    await ensureProfile(profileId, "Ñ prueba dueña");
    const shop = await createShopWithOwner(profileId, {
      name: "Taller Ñ Nuevo",
      canton: "103",
      phone: "8123-4567",
    });
    created.push(shop.id);
    const rows = await owner.query(
      "SELECT profile_id, role FROM memberships WHERE shop_id = $1",
      [shop.id],
    );
    expect(rows.rows).toEqual([{ profile_id: profileId, role: "owner" }]);
    expect(await membershipsOf(profileId)).toEqual([
      { shopId: shop.id, shopName: "Taller Ñ Nuevo", role: "owner" },
    ]);
  });

  it("is atomic: if the owner membership fails, no shop is left behind", async () => {
    const before = (await owner.query("SELECT count(*)::int AS n FROM shops"))
      .rows[0].n;
    // A profile that does not exist: the membership's foreign key fails after the shop insert.
    await expect(
      createShopWithOwner(randomUUID(), {
        name: "Taller Ñ Fantasma",
        canton: "102",
        phone: "2222-3333",
      }),
    ).rejects.toThrow();
    const after = (await owner.query("SELECT count(*)::int AS n FROM shops"))
      .rows[0].n;
    expect(after).toBe(before);
  });
});

const ownedCount = async (profileId: string) =>
  (await membershipsOf(profileId)).filter((m) => m.role === "owner").length;

describe("the shops one person owns", () => {
  const shopFor = (profileId: string, n: number) =>
    createShopWithOwner(profileId, {
      name: `Taller Ñ Límite ${n}`,
      canton: "103",
      phone: "2222-3333",
    }).then((s) => (created.push(s.id), s));

  it("has no limit: Guillermo's invitation is the control now", async () => {
    const profileId = randomUUID();
    await ensureProfile(profileId, "Ñ prueba cuatro talleres");
    for (const n of [1, 2, 3, 4]) await shopFor(profileId, n);
    expect(await ownedCount(profileId)).toBe(4);
  });

  it("refuses a canton that is not an official code", async () => {
    const profileId = randomUUID();
    await ensureProfile(profileId, "Ñ prueba cantón");
    await expect(
      createShopWithOwner(profileId, {
        name: "Taller Ñ Sin Cantón",
        canton: "Desamparados",
        phone: "2222-3333",
      }),
    ).rejects.toThrow();
  });
});

describe("a person's own memberships", () => {
  it("lists every shop the person belongs to, and nothing else", async () => {
    const [ownerA] = seed.profiles.map((p) => p.id);
    expect(await membershipsOf(ownerA)).toEqual([
      { shopId: seed.shops[0].id, shopName: expect.any(String), role: "owner" },
    ]);
    expect(await membershipsOf(seed.profiles[4].id)).toEqual([]);
  });

  it("ensureProfile never overwrites an existing name", async () => {
    const id = randomUUID();
    await ensureProfile(id, "Ñ prueba primera");
    await ensureProfile(id, "Ñ prueba segunda");
    const r = await owner.query("SELECT name FROM profiles WHERE id = $1", [
      id,
    ]);
    expect(r.rows[0].name).toBe("Ñ prueba primera");
  });

  it("a Google name too long for a profile signs the person in, and the name step asks for it", async () => {
    const id = randomUUID();
    await recordSignIn(
      {
        id,
        email: `largo+${id}@example.com`,
        name: `Ñ prueba ${"x".repeat(120)}`,
      },
      true,
    );
    expect(await profileOf(id)).toBeNull();
  });

  it("a Google name makes a profile only on the way to a team invitation: anyone else keeps only an address (R2)", async () => {
    const id = randomUUID();
    const user = { id, email: `google+${id}@gmail.com`, name: "Ñ Google" };
    await recordSignIn(user);
    await recordSignIn(user, false);
    expect(await profileOf(id)).toBeNull();
    await recordSignIn(user, true);
    expect(await profileOf(id)).toMatchObject({ name: "Ñ Google" });
  });
});

describe("where a sign-in lands (the OAuth callback and the code step)", () => {
  const [ownerA] = seed.profiles.map((p) => p.id);
  it.each([
    ["/x/..//evil.example", "/app"],
    ["//evil.example", "/app"],
    ["https://evil.example/app", "/app"],
    ["/app", "/app"],
  ])("with a profile and a shop, next=%s goes to %s", async (next, to) =>
    expect(await destinationAfterSignIn({ id: ownerA }, next)).toBe(to),
  );

  it("with several shops and none chosen: the chooser, carrying next", async () => {
    const id = randomUUID();
    await ensureProfile(id, "Ñ prueba varios");
    const shops = [];
    for (const name of ["Taller Ñ Varios Uno", "Taller Ñ Varios Dos"]) {
      const s = await createShopWithOwner(id, {
        name,
        canton: "103",
        phone: "2222-3333",
      });
      created.push(s.id);
      shops.push(s.id);
    }
    expect(await destinationAfterSignIn({ id }, "/app/perfil")).toBe(
      "/elegir-taller?next=%2Fapp%2Fperfil",
    );
    expect(
      await destinationAfterSignIn({ id }, "/app/perfil", "not-a-shop-of-hers"),
    ).toBe("/elegir-taller?next=%2Fapp%2Fperfil");
    // A shop already chosen: straight on.
    expect(await destinationAfterSignIn({ id }, "/app/perfil", shops[1])).toBe(
      "/app/perfil",
    );
  });

  it("with no profile or no shop, the page for people without a shop carries next", async () => {
    expect(
      await destinationAfterSignIn({ id: randomUUID() }, "/app/perfil"),
    ).toBe("/sin-taller?next=%2Fapp%2Fperfil");
    expect(
      await destinationAfterSignIn({ id: seed.profiles[4].id }, "/app/perfil"),
    ).toBe("/sin-taller?next=%2Fapp%2Fperfil");
  });

  it("with no profile: the name step only for a team invitation's link", async () => {
    const id = randomUUID();
    expect(await destinationAfterSignIn({ id }, "/invitacion/abc")).toBe(
      "/entrar/nombre?next=%2Finvitacion%2Fabc",
    );
    expect(await destinationAfterSignIn({ id }, "/registro/abc")).toBe(
      "/registro/abc",
    );
    expect(await destinationAfterSignIn({ id }, "/registro")).toBe("/registro");
    expect(await destinationAfterSignIn({ id }, "/app")).toBe("/sin-taller");
  });

  it("a next that is the step itself is not carried: the step once, then /app", async () => {
    expect(
      await destinationAfterSignIn({ id: seed.profiles[4].id }, "/sin-taller"),
    ).toBe("/sin-taller");
    const id = randomUUID();
    await ensureProfile(id, "Ñ prueba paso");
    for (const name of ["Taller Ñ Paso Uno", "Taller Ñ Paso Dos"])
      created.push(
        (
          await createShopWithOwner(id, {
            name,
            canton: "103",
            phone: "2222-3333",
          })
        ).id,
      );
    expect(await destinationAfterSignIn({ id }, "/elegir-taller")).toBe(
      "/elegir-taller",
    );
  });

  it("with no shop: the page for people without one, unless a link or the admin's pages brought the person", async () => {
    const noShop = seed.profiles[4].id;
    expect(await destinationAfterSignIn({ id: noShop }, "/app")).toBe(
      "/sin-taller",
    );
    for (const to of [
      "/invitacion/abc",
      "/registro/abc",
      "/admin/invitaciones",
    ])
      expect(await destinationAfterSignIn({ id: noShop }, to)).toBe(to);
  });
});

// The person's own row, written straight to the table as app_self: the database holds the forms' rules.
describe("a profile's fields", () => {
  const runtime = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  afterAll(() => runtime.end());

  it.each([
    ["an empty name", "name", ""],
    ["a name with spaces around it", "name", " Ñ prueba "],
    ["a name past 120 characters", "name", "Ñ".repeat(121)],
    ["a phone not written as the form stores it", "phone", "88887777"],
    ["a phone that is not Costa Rican", "phone", "1234-5678"],
    ["an address in capitals", "email", "Ñ@Example.com"],
    ["an address with spaces around it", "email", " n@example.com"],
  ])("refuses %s", async (_, column, value) => {
    const id = randomUUID();
    await ensureProfile(id, "Ñ prueba campos");
    const c = await runtime.connect();
    try {
      await c.query("BEGIN");
      await c.query("SELECT set_config('app.profile_id', $1, true)", [id]);
      await c.query("SET LOCAL ROLE app_self");
      await expect(
        c.query(`UPDATE profiles SET ${column} = $2 WHERE id = $1`, [
          id,
          value,
        ]),
      ).rejects.toMatchObject({ code: "23514" });
    } finally {
      await c.query("ROLLBACK");
      c.release();
    }
  });
});
