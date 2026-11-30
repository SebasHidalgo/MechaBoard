import { randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import pg from "pg";
import { afterAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@/generated/prisma/client";
import {
  LastOwnerError,
  NotMemberError,
  RoleChangedError,
  ShopLimitError,
  withShop,
} from "@/server/db";
import { mapDbError } from "@/server/db/errors";
import { TenantError } from "@/server/db/tenant";
import { InvitationError } from "@/server/modules/invitations/accept";
import { ensureProfile } from "@/server/modules/people/profile";
import { createShopWithOwner } from "@/server/modules/shops/create";
import { ForbiddenError, type Role } from "@/shared/permissions";

// Every refusal the triggers raise has its own SQLSTATE (class MB, docs/tenancy.md), and
// mapDbError turns it into the app's error from what Prisma 7 with the pg adapter hands back.

const owner = new pg.Pool({ connectionString: process.env.DIRECT_URL });
const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DIRECT_URL }),
});
// As a member, on the app's own connection: the runtime role, which switches to app_user.
const member = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const app = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
});
afterAll(() => Promise.all([member.end(), app.$disconnect()]));
const shops: string[] = [];
const profiles: string[] = [];
afterAll(async () => {
  await owner.query("DELETE FROM shops WHERE id = ANY($1)", [shops]);
  await owner.query("DELETE FROM profiles WHERE id = ANY($1)", [profiles]);
  await owner.end();
  await prisma.$disconnect();
});

async function newPerson(name: string) {
  const id = randomUUID();
  profiles.push(id);
  await ensureProfile(id, name);
  return id;
}

type Shop = {
  shopId: string;
  people: Record<Role, string>;
  memberships: Record<Role, string>;
};
async function shop(): Promise<Shop> {
  const people = {} as Record<Role, string>;
  const memberships = {} as Record<Role, string>;
  const ownerId = await newPerson("Ñ dueña códigos");
  const s = await createShopWithOwner(ownerId, {
    name: "Taller Ñ Códigos",
    canton: "103",
    phone: "2222-3333",
  });
  shops.push(s.id);
  people.owner = ownerId;
  for (const role of ["admin", "reception", "mechanic"] as const) {
    people[role] = await newPerson(`Ñ ${role} códigos`);
    await owner.query(
      "INSERT INTO memberships (shop_id, profile_id, role) VALUES ($1, $2, $3)",
      [s.id, people[role], role],
    );
  }
  const { rows } = await owner.query(
    "SELECT role, id FROM memberships WHERE shop_id = $1",
    [s.id],
  );
  for (const r of rows) memberships[r.role as Role] = r.id;
  return { shopId: s.id, people, memberships };
}

async function invitation(s: Shop, by: Role = "owner") {
  const {
    rows: [{ id }],
  } = await owner.query(
    `INSERT INTO invitations (shop_id, role, token_hash, invited_by, expires_at)
     VALUES ($1, 'mechanic', $2, $3, now() + interval '7 days') RETURNING id`,
    [s.shopId, randomUUID(), s.people[by]],
  );
  return id as string;
}

type Statement = { sql: string; params: unknown[]; as?: Role };

// Runs one statement in a transaction that is always rolled back: as app_user in a member's
// context when `as` names a role, else on the owner connection. Answers the SQLSTATE and text.
async function raised(s: Shop, st: Statement) {
  const c = await (st.as ? member : owner).connect();
  try {
    await c.query("BEGIN");
    if (st.as) {
      await c.query(
        "SELECT set_config('app.shop_id', $1, true), set_config('app.profile_id', $2, true)",
        [s.shopId, s.people[st.as]],
      );
      await c.query("SET LOCAL ROLE app_user");
    }
    await c.query(st.sql, st.params);
    return { code: "none", message: "" };
  } catch (e) {
    return {
      code: (e as { code?: string }).code,
      message: (e as Error).message,
    };
  } finally {
    await c.query("ROLLBACK").then(
      () => c.release(),
      (e: Error) => c.release(e),
    );
  }
}

// The same statement through Prisma, as the app's code meets it; the error it throws, mapped.
async function mapped(s: Shop, st: Statement) {
  const rollback = new Error("rollback");
  const caught = await (st.as ? app : prisma)
    .$transaction(async (tx) => {
      if (st.as) {
        await tx.$executeRaw`SELECT set_config('app.shop_id', ${s.shopId}, true), set_config('app.profile_id', ${s.people[st.as]}, true)`;
        await tx.$executeRaw`SET LOCAL ROLE app_user`;
      }
      await tx.$executeRawUnsafe(st.sql, ...st.params);
      throw rollback;
    })
    .catch((e: unknown) => e);
  expect(caught).not.toBe(rollback);
  return mapDbError(caught);
}

type Case = {
  code: string;
  raised: string;
  statement: (s: Shop) => Promise<Statement>;
  // What the app makes of it; null: an invariant the app never asks to break, so a bug.
  becomes: (abstract new (...a: never[]) => Error) | null;
  reason?: string;
};

const CASES: Case[] = [
  {
    code: "MB001",
    raised: "last_owner",
    statement: async (s) => ({
      sql: "DELETE FROM memberships WHERE id = $1",
      params: [s.memberships.owner],
      as: "owner",
    }),
    becomes: LastOwnerError,
  },
  {
    code: "MB002",
    raised: "self_raise",
    statement: async (s) => ({
      sql: "UPDATE memberships SET role = 'owner' WHERE id = $1",
      params: [s.memberships.admin],
      as: "admin",
    }),
    becomes: ForbiddenError,
  },
  {
    code: "MB003",
    raised: "role_not_allowed",
    statement: async (s) => ({
      sql: "UPDATE memberships SET role = 'reception' WHERE id = $1",
      params: [s.memberships.mechanic],
      as: "reception",
    }),
    becomes: ForbiddenError,
  },
  {
    code: "MB004",
    raised: "owned_shop_limit",
    statement: async (s) => {
      // The admin already owns the limit's worth of shops elsewhere.
      for (let i = 0; i < 3; i++)
        shops.push(
          (
            await createShopWithOwner(s.people.admin, {
              name: `Taller Ñ Propio ${i}`,
              canton: "103",
              phone: "2222-3333",
            })
          ).id,
        );
      return {
        sql: "UPDATE memberships SET role = 'owner' WHERE id = $1",
        params: [s.memberships.admin],
        as: "owner",
      };
    },
    becomes: ShopLimitError,
  },
  {
    code: "MB005",
    raised: "shop_edit_not_allowed",
    statement: async (s) => ({
      sql: "UPDATE shops SET name = 'Otro nombre' WHERE id = $1",
      params: [s.shopId],
      as: "mechanic",
    }),
    becomes: ForbiddenError,
  },
  {
    code: "MB006",
    raised: "membership_immutable",
    statement: async (s) => ({
      sql: "UPDATE memberships SET profile_id = $2 WHERE id = $1",
      params: [s.memberships.mechanic, await newPerson("Ñ otra persona")],
    }),
    becomes: null,
  },
  {
    code: "MB007",
    raised: "invitation_immutable",
    statement: async (s) => ({
      sql: "UPDATE invitations SET role = 'reception' WHERE id = $1",
      params: [await invitation(s)],
    }),
    becomes: null,
  },
  {
    code: "MB008",
    raised: "invitation_unusable",
    // Accepting once the database's clock says it expired (revoked-and-accepted is a check now).
    statement: async (s) => {
      const id = (
        await owner.query(
          `INSERT INTO invitations (shop_id, role, token_hash, invited_by, created_at, expires_at)
           VALUES ($1, 'mechanic', $2, $3, now() - interval '8 days', now() - interval '1 day')
           RETURNING id`,
          [s.shopId, randomUUID(), s.people.owner],
        )
      ).rows[0].id;
      return {
        sql: "UPDATE invitations SET accepted_at = now(), accepted_by = $2 WHERE id = $1",
        params: [id, s.people.mechanic],
      };
    },
    becomes: InvitationError,
    reason: "expired",
  },
  {
    code: "MB010",
    raised: "invitation_email_immutable",
    statement: async (s) => ({
      sql: "INSERT INTO invitation_emails (shop_id, invitation_id, status) VALUES ($1, $2, 'sent')",
      params: [s.shopId, await invitation(s)],
    }),
    becomes: null,
  },
];

describe("database refusals, by code", () => {
  it("lists every code once", () => {
    expect(new Set(CASES.map((c) => c.code)).size).toBe(CASES.length);
  });

  it.each(CASES)(
    "$raised raises $code with its message unchanged",
    async (c) => {
      const s = await shop();
      const st = await c.statement(s);
      const { code, message } = await raised(s, st);
      expect(code).toBe(c.code);
      // The deployed code still reads the text until the merge.
      expect(message).toMatch(new RegExp(`^${c.raised}`));
    },
  );

  it.each(CASES)("mapDbError: $code becomes the app's error", async (c) => {
    const s = await shop();
    const st = await c.statement(s);
    const e = await mapped(s, st);
    if (c.becomes) {
      expect(e).toBeInstanceOf(c.becomes);
      if (c.reason) expect(e).toMatchObject({ reason: c.reason });
    } else {
      // A bug, not a refusal: it stays the database's error.
      expect(e).toBeInstanceOf(Error);
      expect((e as Error).name).toBe("PrismaClientKnownRequestError");
    }
  });

  it("a membership that already exists is the invitation's already_member", async () => {
    const s = await shop();
    const e = await mapped(s, {
      sql: "INSERT INTO memberships (shop_id, profile_id, role) VALUES ($1, $2, 'mechanic')",
      params: [s.shopId, s.people.mechanic],
    });
    expect(e).toBeInstanceOf(InvitationError);
    expect(e).toMatchObject({ reason: "already_member" });
  });

  it("a membership whose shop is gone is the invitation's shop_gone", async () => {
    const s = await shop();
    const e = await mapped(s, {
      sql: "INSERT INTO memberships (shop_id, profile_id, role) VALUES (gen_random_uuid(), $1, 'mechanic')",
      params: [s.people.mechanic],
    });
    expect(e).toBeInstanceOf(InvitationError);
    expect(e).toMatchObject({ reason: "shop_gone" });
  });

  it("any other error passes through unchanged", () => {
    const plain = new Error("last_owner owned_shop_limit");
    expect(mapDbError(plain)).toBe(plain);
    expect(mapDbError("text")).toBe("text");
    expect(mapDbError(null)).toBe(null);
  });

  it("withShop hands back the app's error, not Prisma's", async () => {
    const s = await shop();
    const ctx = {
      profileId: s.people.owner,
      shopId: s.shopId,
      role: "owner" as const,
    };
    await expect(
      withShop(ctx, (db, me) => db.membership.delete({ where: { id: me.id } })),
    ).rejects.toThrow(LastOwnerError);
  });
});

describe("a context that no longer holds", () => {
  it("a removed member is told they are no longer in the shop", async () => {
    const s = await shop();
    await owner.query("DELETE FROM memberships WHERE id = $1", [
      s.memberships.mechanic,
    ]);
    const run = withShop(
      { profileId: s.people.mechanic, shopId: s.shopId, role: "mechanic" },
      async () => null,
    );
    await expect(run).rejects.toThrow(NotMemberError);
    await expect(run).rejects.not.toThrow(TenantError);
  });

  it("a member whose role changed is told so", async () => {
    const s = await shop();
    const run = withShop(
      { profileId: s.people.mechanic, shopId: s.shopId, role: "admin" },
      async () => null,
    );
    await expect(run).rejects.toThrow(RoleChangedError);
    await expect(run).rejects.not.toThrow(TenantError);
  });

  it("a guard violation stays a TenantError: a bug, not the person's access", async () => {
    const s = await shop();
    await expect(
      withShop(
        { profileId: s.people.owner, shopId: s.shopId, role: "owner" },
        (db) =>
          db.shop.create({
            data: { name: "x", canton: "103", phone: "2222-3333" },
          }),
      ),
    ).rejects.toThrow(TenantError);
  });
});
