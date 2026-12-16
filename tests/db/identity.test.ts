import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, describe, expect, it, vi } from "vitest";
import {
  ensureProfile,
  profileOf,
  recordSignIn,
} from "@/server/modules/people/profile";
import { cleanUp } from "./support/contexts";
import { teamInvitation } from "./support/invitations";
import { authUser, newProfile } from "./support/profiles";
import { membershipsOf } from "@/server/modules/shops/create";
import { destinationAfterSignIn } from "@/server/auth/session";
import seed from "../../prisma/seed.json";
import { shopWithOwner } from "../support/shops";
import { rollback } from "./support/rollback";

// The admin's apps, as Auth would list them.
const apps = vi.hoisted(() => ({ verified: [] as { id: string }[] }));
vi.mock("@/server/auth/mfa", () => ({
  ownFactors: async () => ({ verified: apps.verified, unverified: [] }),
}));

// Sign-in and onboarding run before any shop context: these narrow functions are all they get.
const owner = new pg.Pool({ connectionString: process.env.DIRECT_URL });
afterAll(() => owner.end());
afterAll(cleanUp);
const created: string[] = [];
const openLink = async () => (await teamInvitation(null)).hash;
afterAll(async () => {
  await owner.query("DELETE FROM shops WHERE id = ANY($1)", [created]);
  await owner.query("DELETE FROM profiles WHERE name LIKE 'Ñ prueba %'");
});

describe("a person's own memberships", () => {
  it("lists every shop the person belongs to, and nothing else", async () => {
    const [ownerA] = seed.profiles.map((p) => p.id);
    expect(await membershipsOf(ownerA)).toEqual([
      { shopId: seed.shops[0].id, shopName: expect.any(String), role: "owner" },
    ]);
    expect(await membershipsOf(seed.profiles[4].id)).toEqual([]);
  });

  it("ensureProfile makes one on the way to a team link, and never overwrites its name", async () => {
    const id = randomUUID();
    await authUser(id);
    const link = await openLink();
    await ensureProfile(id, "Ñ prueba primera", null, link);
    await ensureProfile(id, "Ñ prueba segunda", null, link);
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
      await openLink(),
    );
    expect(await profileOf(id)).toBeNull();
  });

  it("a Google name makes a profile only on the way to a team invitation: anyone else keeps only an address (R2)", async () => {
    const id = randomUUID();
    const user = { id, email: `google+${id}@gmail.com`, name: "Ñ Google" };
    await authUser(id, user.email);
    await recordSignIn(user);
    await recordSignIn(user, null);
    expect(await profileOf(id)).toBeNull();
    await recordSignIn(user, await openLink());
    expect(await profileOf(id)).toMatchObject({ name: "Ñ Google" });
  });

  it("the database makes no profile without an invitation, whatever the server asks", async () => {
    const id = randomUUID();
    await expect(
      ensureProfile(id, "Ñ prueba sin invitación", null, null),
    ).rejects.toThrow(/profile_not_allowed/);
    await expect(
      ensureProfile(id, "Ñ prueba sin invitación", null, "f".repeat(64)),
    ).rejects.toThrow(/profile_not_allowed/);
    expect(await profileOf(id)).toBeNull();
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
    await newProfile(id, "Ñ prueba varios");
    const shops = [];
    for (const name of ["Taller Ñ Varios Uno", "Taller Ñ Varios Dos"]) {
      const s = await shopWithOwner(id, {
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
    await newProfile(id, "Ñ prueba paso");
    for (const name of ["Taller Ñ Paso Uno", "Taller Ñ Paso Dos"])
      created.push(
        (
          await shopWithOwner(id, {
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

// docs/tenancy.md, "The platform operator": an admin's account is Administración's only.
describe("where an admin's sign-in lands", () => {
  const admins: string[] = [];
  async function listedAdmin() {
    const id = randomUUID();
    admins.push(id);
    await owner.query(
      "INSERT INTO auth.users (id, email, email_confirmed_at) VALUES ($1, $2, now())",
      [id, `admin-${id}@prueba.cr`],
    );
    await newProfile(id, "Ñ prueba admin");
    await owner.query("INSERT INTO platform_admins (profile_id) VALUES ($1)", [
      id,
    ]);
    return id;
  }
  afterAll(async () => {
    await owner.query(
      "DELETE FROM platform_admins WHERE profile_id = ANY($1)",
      [admins],
    );
    await owner.query("DELETE FROM profiles WHERE id = ANY($1)", [admins]);
    await owner.query("DELETE FROM auth.users WHERE id = ANY($1)", [admins]);
  });

  it("without the second factor: straight to its code screen, whatever next was", async () => {
    const id = await listedAdmin();
    apps.verified = [{ id: randomUUID() }];
    for (const next of ["/app", "/app/perfil", "/sin-taller", "/admin"])
      expect(await destinationAfterSignIn({ id, aal: "aal1" }, next)).toBe(
        "/admin/verificar",
      );
    expect(
      await destinationAfterSignIn({ id, aal: "aal1" }, "/admin/talleres"),
    ).toBe("/admin/verificar?next=%2Fadmin%2Ftalleres");
  });

  it("with no app set up yet: to enrolment", async () => {
    const id = await listedAdmin();
    apps.verified = [];
    expect(await destinationAfterSignIn({ id, aal: "aal1" }, "/app")).toBe(
      "/admin/seguridad",
    );
  });

  it("with the second factor: Administración, or the page of it that next names", async () => {
    const id = await listedAdmin();
    expect(await destinationAfterSignIn({ id, aal: "aal2" }, "/app")).toBe(
      "/admin",
    );
    expect(
      await destinationAfterSignIn({ id, aal: "aal2" }, "/admin/registro"),
    ).toBe("/admin/registro");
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
    await newProfile(id, "Ñ prueba campos");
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
      await rollback(c);
    }
  });
});
