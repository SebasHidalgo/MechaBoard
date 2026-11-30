import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  ForbiddenError,
  ROLES,
  can,
  type Attempt,
  type Role,
} from "@/shared/permissions";
import { LastOwnerError, NotMemberError, RoleChangedError } from "@/server/db";
import { ensureProfile } from "@/server/modules/people/profile";
import {
  ShopLimitError,
  createShopWithOwner,
} from "@/server/modules/shops/create";
import { MAX_OWNED_SHOPS } from "@/server/auth/rules";
import {
  changeRole,
  handOverShop,
  inviteMember,
  leaveShop,
  removeMember,
  revokeInvitation,
} from "@/server/modules/shops/members";

// The role rules, enforced twice: by the server functions (called as a forged request would call
// them) and by the database alone (raw SQL as app_user). Both must agree with the permission map.

const owner = new pg.Pool({ connectionString: process.env.DIRECT_URL });
// As a member, on the app's own connection: the runtime role, which switches to app_user.
const member = new pg.Pool({ connectionString: process.env.DATABASE_URL });
afterAll(() => member.end());
const shops: string[] = [];
const profiles: string[] = [];
afterAll(async () => {
  await owner.query("DELETE FROM shops WHERE id = ANY($1)", [shops]);
  await owner.query("DELETE FROM profiles WHERE id = ANY($1)", [profiles]);
  await owner.end();
});

type Member = { profileId: string; membershipId: string };
type Fixture = {
  shopId: string;
  // a: one acting member per role; t: one target member per role (so two owners in all).
  a: Record<Role, Member>;
  t: Record<Role, Member>;
};

// A shop with a member per role on each side, straight in the database.
async function fixture(roles: readonly Role[] = ROLES): Promise<Fixture> {
  const people = [
    ...roles.map((r) => ({ side: "a" as const, role: r, id: randomUUID() })),
    ...roles.map((r) => ({ side: "t" as const, role: r, id: randomUUID() })),
  ];
  profiles.push(...people.map((p) => p.id));
  for (const p of people)
    await ensureProfile(p.id, `Ñ matriz ${p.side} ${p.role}`);
  const {
    rows: [{ id: shopId }],
  } = await owner.query(
    "INSERT INTO shops (name, canton, phone) VALUES ('Taller Ñ Matriz', '103', '2222-3333') RETURNING id",
  );
  shops.push(shopId);
  // Owners first: a shop never lacks one while the rest join.
  const ordered = [...people].sort((x, y) =>
    x.role === "owner" ? -1 : y.role === "owner" ? 1 : 0,
  );
  const f = { shopId, a: {}, t: {} } as Fixture;
  for (const p of ordered) {
    const {
      rows: [{ id }],
    } = await owner.query(
      "INSERT INTO memberships (shop_id, profile_id, role) VALUES ($1, $2, $3) RETURNING id",
      [shopId, p.id, p.role],
    );
    f[p.side][p.role] = { profileId: p.id, membershipId: id };
  }
  return f;
}

// The acting member's and the target's roles, in that order.
async function rolesOf(f: Fixture, actor: Role, target: Role) {
  const { rows } = await owner.query(
    "SELECT role::text FROM memberships WHERE id = ANY($1) ORDER BY array_position($1, id)",
    [[f.a[actor].membershipId, f.t[target].membershipId]],
  );
  return rows.map((r) => r.role);
}

const ctxOf = (f: Fixture, role: Role) =>
  ({ profileId: f.a[role].profileId, shopId: f.shopId, role }) as const;

async function invitationRow(f: Fixture, role: Role) {
  const {
    rows: [{ id }],
  } = await owner.query(
    `INSERT INTO invitations (shop_id, role, token_hash, invited_by, expires_at)
     VALUES ($1, $2, $3, $4, now() + interval '7 days') RETURNING id`,
    [f.shopId, role, randomUUID(), f.a.owner.profileId],
  );
  return id as string;
}

// Everything an action can change: the shop's memberships and its open invitations.
async function snapshot(shopId: string) {
  const m = await owner.query(
    "SELECT id, role FROM memberships WHERE shop_id = $1 ORDER BY id",
    [shopId],
  );
  const i = await owner.query(
    "SELECT count(*)::int AS open FROM invitations WHERE shop_id = $1 AND revoked_at IS NULL",
    [shopId],
  );
  return JSON.stringify([m.rows, i.rows[0].open]);
}

// Raw SQL as app_user inside the acting member's context; always rolled back.
async function asMember<T>(
  f: Fixture,
  role: Role,
  fn: (c: pg.PoolClient) => Promise<T>,
) {
  const c = await member.connect();
  try {
    await c.query("BEGIN");
    await c.query(
      "SELECT set_config('app.shop_id', $1, true), set_config('app.profile_id', $2, true)",
      [f.shopId, f.a[role].profileId],
    );
    await c.query("SET LOCAL ROLE app_user");
    return await fn(c);
  } finally {
    // A client whose rollback fails is discarded, never returned to the pool.
    await c.query("ROLLBACK").then(
      () => c.release(),
      (e: Error) => c.release(e),
    );
  }
}

// Every combination the map describes.
const others = (role: Role) => ROLES.filter((r) => r !== role);
const combos: { actor: Role; attempt: Attempt }[] = [];
for (const actor of ROLES) {
  for (const role of ROLES) {
    combos.push({ actor, attempt: { action: "invite", role } });
    combos.push({ actor, attempt: { action: "revokeInvitation", role } });
    combos.push({ actor, attempt: { action: "removeMember", target: role } });
    for (const to of others(role))
      combos.push({
        actor,
        attempt: { action: "changeRole", target: role, to },
      });
    for (const stayAs of others("owner"))
      combos.push({
        actor,
        attempt: { action: "handOver", target: role, stayAs },
      });
  }
  for (const to of others(actor))
    combos.push({
      actor,
      attempt: { action: "changeRole", target: actor, to, self: true },
    });
  combos.push({ actor, attempt: { action: "leave" } });
}
const label = (c: { actor: Role; attempt: Attempt }) =>
  `${c.actor} ${JSON.stringify(c.attempt)}`;

describe(`the permission matrix (${combos.length} combinations)`, () => {
  it("covers 160 combinations", () => expect(combos).toHaveLength(160));

  describe("through the server functions", () => {
    it.each(combos.map((c) => [label(c), c] as const))(
      "%s",
      async (_, { actor, attempt }) => {
        const f = await fixture();
        const ctx = ctxOf(f, actor);
        const open =
          attempt.action === "revokeInvitation"
            ? await invitationRow(f, attempt.role)
            : "";
        const before = await snapshot(f.shopId);
        const run = async () => {
          switch (attempt.action) {
            case "invite":
              return inviteMember(ctx, attempt.role);
            case "revokeInvitation":
              return revokeInvitation(ctx, open);
            case "changeRole":
              return changeRole(
                ctx,
                (attempt.self ? f.a[actor] : f.t[attempt.target]).membershipId,
                attempt.to,
              );
            case "removeMember":
              return removeMember(ctx, f.t[attempt.target].membershipId);
            case "leave":
              return leaveShop(ctx);
            case "handOver":
              return handOverShop(
                ctx,
                f.t[attempt.target].membershipId,
                attempt.stayAs,
              );
          }
        };
        if (can(actor, attempt)) {
          await run();
          expect(await snapshot(f.shopId)).not.toBe(before);
          if (attempt.action === "handOver")
            expect(await rolesOf(f, actor, attempt.target)).toEqual([
              attempt.stayAs,
              "owner",
            ]);
        } else {
          await expect(run()).rejects.toThrow(ForbiddenError);
          expect(await snapshot(f.shopId)).toBe(before);
        }
      },
    );
  });

  describe("through raw SQL as app_user", () => {
    const refused =
      /role_not_allowed|self_raise|row-level security|permission denied/;
    let f: Fixture;
    const invitations: Partial<Record<Role, string>> = {};
    beforeAll(async () => {
      f = await fixture();
      for (const r of ROLES) invitations[r] = await invitationRow(f, r);
    });

    it.each(combos.map((c) => [label(c), c] as const))(
      "%s",
      async (_, { actor, attempt }) => {
        const outcome = await asMember(f, actor, async (c) => {
          const q = (sql: string, params: unknown[]) =>
            c.query(sql, params).then((r) => r.rowCount ?? 0);
          try {
            switch (attempt.action) {
              case "invite":
                return await q(
                  `INSERT INTO invitations (shop_id, role, token_hash, invited_by)
                   VALUES (app.shop_id(), $1, $2, app.profile_id())`,
                  [attempt.role, randomUUID()],
                );
              case "revokeInvitation":
                return await q(
                  "UPDATE invitations SET revoked_at = now(), revoked_by = app.profile_id() WHERE id = $1",
                  [invitations[attempt.role]],
                );
              case "changeRole":
                return await q(
                  "UPDATE memberships SET role = $2 WHERE id = $1",
                  [
                    (attempt.self ? f.a[actor] : f.t[attempt.target])
                      .membershipId,
                    attempt.to,
                  ],
                );
              case "removeMember":
                return await q("DELETE FROM memberships WHERE id = $1", [
                  f.t[attempt.target].membershipId,
                ]);
              case "leave":
                return await q(
                  "DELETE FROM memberships WHERE profile_id = app.profile_id()",
                  [],
                );
              case "handOver": {
                await q("UPDATE memberships SET role = 'owner' WHERE id = $1", [
                  f.t[attempt.target].membershipId,
                ]);
                await q(
                  "UPDATE memberships SET role = $1 WHERE profile_id = app.profile_id()",
                  [attempt.stayAs],
                );
                // Both final roles, inside the same transaction.
                const { rows } = await c.query(
                  "SELECT role::text FROM memberships WHERE id = ANY($1) ORDER BY array_position($1, id)",
                  [[f.a[actor].membershipId, f.t[attempt.target].membershipId]],
                );
                return rows.map((r) => r.role).join(",") ===
                  `${attempt.stayAs},owner`
                  ? 1
                  : `roles ${rows.map((r) => r.role).join(",")}`;
              }
            }
          } catch (e) {
            return (e as Error).message;
          }
        });
        if (can(actor, attempt)) expect(outcome).toBeGreaterThan(0);
        // Refused by a trigger or a grant, or by RLS: a row the actor may not see changes nothing
        // (reception and mechanics see no invitation). Allowed attempts above use the same rows.
        else if (outcome !== 0) expect(String(outcome)).toMatch(refused);
      },
    );
  });
});

describe("the special cases", () => {
  it("an admin cannot raise themselves, at either layer", async () => {
    const f = await fixture();
    await expect(
      changeRole(ctxOf(f, "admin"), f.a.admin.membershipId, "owner"),
    ).rejects.toThrow(ForbiddenError);
    const outcome = await asMember(f, "admin", (c) =>
      c
        .query("UPDATE memberships SET role = 'owner' WHERE id = $1", [
          f.a.admin.membershipId,
        ])
        .catch((e: Error) => e.message),
    );
    expect(String(outcome)).toMatch(/role_not_allowed|self_raise/);
  });

  it("the last owner can neither leave nor step down, at either layer", async () => {
    const f = await fixture(["owner", "admin"]);
    // The fixture has two owners; one goes, a single owner remains.
    await removeMember(ctxOf(f, "owner"), f.t.owner.membershipId);
    await expect(leaveShop(ctxOf(f, "owner"))).rejects.toThrow(LastOwnerError);
    await expect(
      changeRole(ctxOf(f, "owner"), f.a.owner.membershipId, "admin"),
    ).rejects.toThrow(LastOwnerError);
    for (const sql of [
      "DELETE FROM memberships WHERE id = $1",
      "UPDATE memberships SET role = 'mechanic' WHERE id = $1",
    ]) {
      const outcome = await asMember(f, "owner", (c) =>
        c.query(sql, [f.a.owner.membershipId]).catch((e: Error) => e.message),
      );
      expect(String(outcome)).toMatch(/last_owner/);
    }
    const { rows } = await owner.query(
      "SELECT role FROM memberships WHERE id = $1",
      [f.a.owner.membershipId],
    );
    expect(rows[0].role).toBe("owner");
  });

  it("two owners stepping down at once: exactly one succeeds", async () => {
    const f = await fixture(["owner"]);
    const ctxT = {
      profileId: f.t.owner.profileId,
      shopId: f.shopId,
      role: "owner",
    } as const;
    const results = await Promise.allSettled([
      changeRole(ctxOf(f, "owner"), f.a.owner.membershipId, "admin"),
      changeRole(ctxT, f.t.owner.membershipId, "admin"),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const rejected = results.find((r) => r.status === "rejected");
    expect(rejected?.reason).toBeInstanceOf(LastOwnerError);
    const { rows } = await owner.query(
      "SELECT count(*)::int AS n FROM memberships WHERE shop_id = $1 AND role = 'owner'",
      [f.shopId],
    );
    expect(rows[0].n).toBe(1);
  });

  it("a promotion to owner counts toward the limit of 3 owned shops, at either layer", async () => {
    const f = await fixture();
    const busy = f.t.mechanic.profileId;
    for (const n of [1, 2, 3]) {
      const s = await createShopWithOwner(busy, {
        name: `Taller Ñ Ocupado ${n}`,
        canton: "103",
        phone: "2222-3333",
      });
      shops.push(s.id);
    }
    await expect(
      changeRole(ctxOf(f, "owner"), f.t.mechanic.membershipId, "owner"),
    ).rejects.toThrow(ShopLimitError);
    const outcome = await asMember(f, "owner", (c) =>
      c
        .query("UPDATE memberships SET role = 'owner' WHERE id = $1", [
          f.t.mechanic.membershipId,
        ])
        .catch((e: Error) => e.message),
    );
    expect(String(outcome)).toMatch(/owned_shop_limit/);
    // Even the owner connection cannot give them a fourth: the trigger, not only the server's count.
    const other = await fixture(["owner"]);
    await expect(
      owner.query(
        "INSERT INTO memberships (shop_id, profile_id, role) VALUES ($1, $2, 'owner')",
        [other.shopId, busy],
      ),
    ).rejects.toThrow(/owned_shop_limit/);
  });

  it("a demoted admin's next action is refused", async () => {
    const f = await fixture();
    const admin = ctxOf(f, "admin");
    await inviteMember(admin, "mechanic");
    await changeRole(ctxOf(f, "owner"), f.a.admin.membershipId, "reception");
    // The context from before the demotion no longer matches the membership.
    await expect(inviteMember(admin, "mechanic")).rejects.toThrow(
      RoleChangedError,
    );
    // The next request reads the new role, and reception invites nobody.
    await expect(
      inviteMember({ ...admin, role: "reception" }, "mechanic"),
    ).rejects.toThrow(ForbiddenError);
  });

  it("a removed member gets no context on their next request", async () => {
    const f = await fixture();
    await removeMember(ctxOf(f, "owner"), f.t.mechanic.membershipId);
    await expect(
      leaveShop({
        profileId: f.t.mechanic.profileId,
        shopId: f.shopId,
        role: "mechanic",
      }),
    ).rejects.toThrow(NotMemberError);
  });

  it("the database and the server agree on the owned-shop limit", async () => {
    const { rows } = await owner.query("SELECT app.max_owned_shops() AS n");
    expect(rows[0].n).toBe(MAX_OWNED_SHOPS);
  });
});
