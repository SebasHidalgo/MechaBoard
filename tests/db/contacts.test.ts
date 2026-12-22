import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { InviteEmailError, withShop, type ShopContext } from "@/server/db";
import { profileOf } from "@/server/modules/people/profile";
import { newProfile } from "./support/profiles";
import { shopDetails } from "@/server/modules/shops/admin";
import { shopWithOwner } from "../support/shops";
import {
  inviteMember,
  listMembershipEvents,
  listTeam,
  resendInvitation,
  revokeInvitation,
} from "@/server/modules/shops/members";
import { ForbiddenError, type Role } from "@/shared/permissions";
import { serial } from "../support/unique";

// #19: who reads a colleague's phone and email: docs/tenancy.md, "Contact data".

const owner = new pg.Pool({ connectionString: process.env.DIRECT_URL });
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
  const phone = `8${String(n).padStart(3, "0")}-${serial().slice(-4)}`;
  await newProfile(id, name, null, email);
  await owner.query("UPDATE profiles SET phone = $2 WHERE id = $1", [
    id,
    phone,
  ]);
  return { id, phone, email };
}

beforeAll(async () => {
  const head = await person("Ñ dueña contactos", 0);
  const s = await shopWithOwner(head.id, {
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
  const other = await shopWithOwner(n.id, {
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
  it.each(["phone", "email"])(
    "reads no colleague's %s from profiles",
    async (column) => {
      const other = team[role === "owner" ? "mechanic" : "owner"];
      await expect(
        withShop(team[role].ctx, (db) =>
          db.$queryRawUnsafe(
            `SELECT ${column} FROM profiles WHERE id = '${other.id}'`,
          ),
        ),
      ).rejects.toMatchObject({
        meta: { driverAdapterError: { cause: { originalCode: "42501" } } },
      });
    },
  );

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
  const manager = role === "owner" || role === "admin";
  // The team page, the screen's one source of contacts: owners and admins only, the database's rows.
  it(
    manager
      ? "gets every colleague's phone and email with the team"
      : "is refused the team, contacts and all",
    async () => {
      const answer = await listTeam(team[role].ctx).catch((e: Error) => e.name);
      if (!manager) {
        expect(answer).toBe("ForbiddenError");
        return;
      }
      const members = (answer as Awaited<ReturnType<typeof listTeam>>).members;
      for (const r of ROLES)
        expect(members.find((m) => m.profileId === team[r].id)).toMatchObject({
          phone: team[r].phone,
          email: team[r].email,
        });
    },
  );

  // Every other server answer that names people: the history, the shop's card, an invitation.
  it("gets no colleague's phone or email from the history, the shop's details or an invitation", async () => {
    const me = team[role];
    const answers = await Promise.all(
      [
        listMembershipEvents,
        shopDetails,
        (ctx: ShopContext) => inviteMember(ctx, "mechanic"),
        (ctx: ShopContext) =>
          inviteMember(ctx, "mechanic", `nadie-${randomUUID()}@example.com`),
      ].map((read) => read(me.ctx).catch((e: Error) => e.name)),
    );
    const text = JSON.stringify(answers);
    // Owners and admins invite; the rest are refused before anything is read.
    const invites = answers.slice(2).map((a) => typeof a === "string");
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

// Only owners and admins read it, at the server and in the database; the others see no invitation.
describe.each(ROLES)("as %s, a pending invitation's address", (role) => {
  const invitee = `invitada-${randomUUID()}@example.com`;
  let invitationId: string;
  beforeAll(async () => {
    invitationId = (await inviteMember(team.owner.ctx, "mechanic", invitee)).id;
  });
  const manages = role === "owner" || role === "admin";

  it(
    manages ? "is readable in the database" : "is not readable in the database",
    async () => {
      const rows = await withShop(
        team[role].ctx,
        (db) =>
          db.$queryRaw<
            { email: string }[]
          >`SELECT email FROM invitations WHERE id = ${invitationId}::uuid`,
      );
      expect(rows.map((r) => r.email)).toEqual(manages ? [invitee] : []);
    },
  );

  // Its email rows hold the link's hash and whether it went out: the invitation's own readers only.
  it(
    manages
      ? "has its email rows readable in the database"
      : "has no email row readable in the database",
    async () => {
      const rows = await withShop(
        team[role].ctx,
        (db) =>
          db.$queryRaw<
            { status: string; token_hash: string }[]
          >`SELECT status::text, token_hash FROM invitation_emails WHERE invitation_id = ${invitationId}::uuid`,
      );
      expect(rows.map((r) => r.status)).toEqual(manages ? ["pending"] : []);
    },
  );

  it(manages ? "is on the team page" : "is refused by the server", async () => {
    const team_ = await listTeam(team[role].ctx).catch((e: Error) => e);
    if (manages) expect(JSON.stringify(team_)).toContain(invitee);
    else expect(team_).toBeInstanceOf(ForbiddenError);
  });

  if (!manages)
    it("cannot revoke or resend it either: the same refusal as before", async () => {
      await expect(
        revokeInvitation(team[role].ctx, invitationId),
      ).rejects.toBeInstanceOf(ForbiddenError);
      await expect(
        resendInvitation(team[role].ctx, invitationId),
      ).rejects.toBeInstanceOf(ForbiddenError);
    });
});
