import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { InviteEmailError, withShop, type ShopContext } from "@/server/db";
import { ensureProfile, profileOf } from "@/server/modules/people/profile";
import { shopDetails } from "@/server/modules/shops/admin";
import { createShopWithOwner } from "@/server/modules/shops/create";
import {
  inviteMember,
  listMembershipEvents,
  listTeam,
} from "@/server/modules/shops/members";
import type { Role } from "@/shared/permissions";

// #19: a colleague's phone and email reach only the owners and admins of a shop they share; a person
// always reaches their own. app_user reads no phone column, and its one way to contacts is
// app.member_contacts(), for the acting member's role as the database knows it. The server sends
// nobody a colleague's contacts. (app_user's read of profiles.email goes with the follow-up.)

const owner = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const shops: string[] = [];
const profiles: string[] = [];
afterAll(async () => {
  await owner.query("DELETE FROM shops WHERE id = ANY($1)", [shops]);
  await owner.query("DELETE FROM profiles WHERE id = ANY($1)", [profiles]);
  await owner.end();
});

type Person = { id: string; phone: string; email: string; ctx: ShopContext };
const ROLES: Role[] = ["owner", "admin", "reception", "mechanic"];
const team = {} as Record<Role, Person>;
let neighbour: Person;

async function person(name: string, n: number) {
  const id = randomUUID();
  profiles.push(id);
  const email = `contacto-${n}-${randomUUID()}@example.com`;
  const phone = `8${String(n).padStart(3, "0")}-${randomUUID().slice(0, 4)}`;
  await ensureProfile(id, name, null, email);
  await owner.query("UPDATE profiles SET phone = $2 WHERE id = $1", [
    id,
    phone,
  ]);
  return { id, phone, email };
}

beforeAll(async () => {
  const head = await person("Ñ dueña contactos", 0);
  const s = await createShopWithOwner(head.id, {
    name: "Taller Ñ Contactos",
    canton: "103",
    phone: "2222-5555",
  });
  shops.push(s.id);
  team.owner = {
    ...head,
    ctx: { profileId: head.id, shopId: s.id, role: "owner" },
  };
  for (const [i, role] of ROLES.slice(1).entries()) {
    const p = await person(`Ñ ${role} contactos`, i + 1);
    await owner.query(
      "INSERT INTO memberships (shop_id, profile_id, role) VALUES ($1, $2, $3)",
      [s.id, p.id, role],
    );
    team[role] = { ...p, ctx: { profileId: p.id, shopId: s.id, role } };
  }
  // Someone who shares no shop with them.
  const n = await person("Ñ vecino contactos", 9);
  const other = await createShopWithOwner(n.id, {
    name: "Taller Ñ Al Lado",
    canton: "103",
    phone: "2222-6666",
  });
  shops.push(other.id);
  neighbour = {
    ...n,
    ctx: { profileId: n.id, shopId: other.id, role: "owner" },
  };
});

const contactsAs = (ctx: ShopContext) =>
  withShop(
    ctx,
    (db) =>
      db.$queryRaw<{ profile_id: string; phone: string; email: string }[]>`
      SELECT profile_id, phone, email FROM app.member_contacts() ORDER BY email`,
  );
const all = () =>
  ROLES.map((r) => team[r])
    .map((p) => ({ profile_id: p.id, phone: p.phone, email: p.email }))
    .sort((a, b) => a.email.localeCompare(b.email));

describe.each(ROLES)("as %s, in the database", (role) => {
  it("reads no colleague's phone from profiles", async () => {
    const other = team[role === "owner" ? "mechanic" : "owner"];
    await expect(
      withShop(team[role].ctx, (db) =>
        db.$queryRawUnsafe(
          `SELECT phone FROM profiles WHERE id = '${other.id}'`,
        ),
      ),
    ).rejects.toMatchObject({
      meta: { driverAdapterError: { cause: { originalCode: "42501" } } },
    });
  });

  it(
    role === "owner" || role === "admin"
      ? "reaches every member's contacts, and no one outside the shop"
      : "reaches only their own contacts",
    async () => {
      const seen = await contactsAs(team[role].ctx);
      const me = team[role];
      expect(seen).toEqual(
        role === "owner" || role === "admin"
          ? all()
          : [{ profile_id: me.id, phone: me.phone, email: me.email }],
      );
      expect(JSON.stringify(seen)).not.toContain(neighbour.email);
    },
  );
});

describe.each(ROLES)("as %s, from the server", (role) => {
  // Every server answer that names people: the team, the history, the shop's card, an invitation.
  it("gets no colleague's phone or email from the team, the history, the shop's details or an invitation", async () => {
    const me = team[role];
    const answers = await Promise.all(
      [
        listTeam,
        listMembershipEvents,
        shopDetails,
        (ctx: ShopContext) => inviteMember(ctx, "mechanic"),
        (ctx: ShopContext) =>
          inviteMember(ctx, "mechanic", `nadie-${randomUUID()}@example.com`),
      ].map((read) => read(me.ctx).catch((e: Error) => e.name)),
    );
    const text = JSON.stringify(answers);
    // Owners and admins invite; the rest are refused before anything is read.
    const invites = answers.slice(3).map((a) => typeof a === "string");
    expect(invites).toEqual(
      role === "reception" || role === "mechanic"
        ? [true, true]
        : [false, false],
    );
    for (const r of ROLES.filter((r) => r !== role)) {
      expect(text).not.toContain(team[r].phone);
      expect(text).not.toContain(team[r].email);
    }
  });

  it("always sees their own phone", async () => {
    expect((await profileOf(team[role].id))?.phone).toBe(team[role].phone);
  });
});

// The invitation's check for an address already in the shop reads contacts the same way.
describe.each(["owner", "admin"] as const)(
  "an invitation from the %s",
  (role) => {
    it("finds a member by their address, and names them", async () => {
      await expect(
        inviteMember(
          team[role].ctx,
          "mechanic",
          team.mechanic.email.toUpperCase(),
        ),
      ).rejects.toEqual(
        new InviteEmailError("already_member", "Ñ mechanic contactos"),
      );
    });
  },
);

// The follow-up migration revokes app_user's read of profiles.email; this code must not need it. The
// revoke is committed for the test (the app's connections are their own) and always put back.
describe("without app_user's read of profiles.email", () => {
  it("every path still works: the invitation check, the team, the history", async () => {
    await owner.query("REVOKE SELECT (email) ON public.profiles FROM app_user");
    try {
      await expect(
        inviteMember(team.admin.ctx, "mechanic", team.reception.email),
      ).rejects.toEqual(
        new InviteEmailError("already_member", "Ñ reception contactos"),
      );
      const fresh = await inviteMember(
        team.owner.ctx,
        "mechanic",
        `nuevo-${randomUUID()}@example.com`,
      );
      expect(fresh.email).toMatch(/^nuevo-/);
      await listTeam(team.owner.ctx);
      await listMembershipEvents(team.owner.ctx);
    } finally {
      await owner.query("GRANT SELECT (email) ON public.profiles TO app_user");
    }
  });
});
