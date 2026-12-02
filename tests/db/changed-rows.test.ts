import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, describe, expect, it } from "vitest";
import type { ShopContext } from "@/server/db";
import { hashToken } from "@/server/modules/invitations/accept";
import { ensureProfile } from "@/server/modules/people/profile";
import { createShopWithOwner } from "@/server/modules/shops/create";
import { ForbiddenError } from "@/shared/permissions";
import {
  RowChangedError,
  changeRole,
  handOverShop,
  inviteMember,
  removeMember,
  resendInvitation,
  revokeInvitation,
} from "@/server/modules/shops/members";

// A page left open acts on a row that changed meanwhile: the module says what the row is now.
const owner = new pg.Pool({ connectionString: process.env.DIRECT_URL });
const shops: string[] = [];
const profiles: string[] = [];
afterAll(async () => {
  await owner.query("DELETE FROM shops WHERE id = ANY($1)", [shops]);
  await owner.query("DELETE FROM profiles WHERE id = ANY($1)", [profiles]);
  await owner.end();
});

async function person(name: string, roleForm: "feminine" | null = null) {
  const id = randomUUID();
  profiles.push(id);
  await ensureProfile(id, name, roleForm, null);
  return id;
}

async function shop() {
  const ownerId = await person("Ñ dueña cambios");
  const s = await createShopWithOwner(ownerId, {
    name: "Taller Ñ Cambios",
    canton: "103",
    phone: "2222-3333",
  });
  shops.push(s.id);
  const asOwner: ShopContext = {
    profileId: ownerId,
    shopId: s.id,
    role: "owner",
  };
  return { id: s.id, asOwner };
}

async function member(shopId: string, name: string, role: string) {
  const id = await person(name, "feminine");
  const {
    rows: [m],
  } = await owner.query(
    "INSERT INTO memberships (shop_id, profile_id, role) VALUES ($1, $2, $3) RETURNING id",
    [shopId, id, role],
  );
  return m.id as string;
}

// Resolves once `n` sessions wait on a lock the holder keeps.
async function waitingOn(holder: pg.PoolClient, n: number) {
  const pid = (await holder.query("SELECT pg_backend_pid() AS pid")).rows[0]
    .pid as number;
  for (const until = Date.now() + 10_000; Date.now() < until;) {
    const { rows } = await owner.query(
      "SELECT count(*)::int AS n FROM pg_stat_activity WHERE $1::int = ANY (pg_blocking_pids(pid))",
      [pid],
    );
    if (rows[0].n >= n) return;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error(`Fewer than ${n} sessions waited on the held row.`);
}

const changed = (e: unknown) =>
  e instanceof RowChangedError ? e.change : { not: String(e) };

// An invitation the page showed as pending, and what happened to it in another tab since.
async function invitationThat(
  now: "revoked" | "accepted" | "expired",
  s: Awaited<ReturnType<typeof shop>>,
) {
  const email = `cambio-${now}-${randomUUID()}@example.com`;
  const by = s.asOwner.profileId;
  // Its expiry never changes (the database refuses it): one that ran out is written so.
  if (now === "expired")
    return (
      await owner.query(
        `INSERT INTO invitations (shop_id, role, email, token_hash, invited_by, created_at, expires_at)
         VALUES ($1, 'mechanic', $2, $3, $4, now() - interval '8 days', now() - interval '1 minute') RETURNING id`,
        [s.id, email, hashToken(randomUUID()), by],
      )
    ).rows[0].id as string;
  const { id } = await inviteMember(s.asOwner, "mechanic", email);
  await owner.query(
    now === "revoked"
      ? "UPDATE invitations SET revoked_at = now(), revoked_by = $2 WHERE id = $1"
      : "UPDATE invitations SET accepted_at = now(), accepted_by = $2 WHERE id = $1",
    [id, by],
  );
  return id;
}

describe("an invitation that is no longer pending", () => {
  for (const now of ["revoked", "accepted", "expired"] as const)
    for (const [action, run] of [
      ["revoke", revokeInvitation],
      ["resend", resendInvitation],
    ] as const)
      it(`${action} on one ${now} meanwhile: says it is ${now}, changes nothing`, async () => {
        const s = await shop();
        const id = await invitationThat(now, s);
        const before = (
          await owner.query("SELECT * FROM invitations WHERE id = $1", [id])
        ).rows[0];
        expect(
          changed(
            await run(s.asOwner, id).then(
              () => "done",
              (e) => e,
            ),
          ),
        ).toEqual({ row: "invitation", now });
        expect(
          (await owner.query("SELECT * FROM invitations WHERE id = $1", [id]))
            .rows[0],
        ).toEqual(before);
      });

  // Another revocation in flight: this one reads it pending, its update waits, then finds nothing left to revoke.
  it("a revocation that lands while another is in flight is told it was revoked", async () => {
    const s = await shop();
    const { id } = await inviteMember(s.asOwner, "mechanic");
    const other = await owner.connect();
    try {
      await other.query("BEGIN");
      await other.query(
        "UPDATE invitations SET revoked_at = now(), revoked_by = $2 WHERE id = $1",
        [id, s.asOwner.profileId],
      );
      const mine = revokeInvitation(s.asOwner, id).then(
        () => "revoked here",
        (e: unknown) => e,
      );
      await waitingOn(other, 1);
      await other.query("COMMIT");
      expect(changed(await mine)).toEqual({
        row: "invitation",
        now: "revoked",
      });
    } finally {
      await other.query("ROLLBACK").catch(() => {});
      other.release();
    }
  });
});

describe("a member who changed meanwhile", () => {
  it("removed: every action on them says they are gone", async () => {
    const s = await shop();
    const id = await member(s.id, "Ñ Se Fue", "mechanic");
    await owner.query("DELETE FROM memberships WHERE id = $1", [id]);
    for (const act of [
      () => changeRole(s.asOwner, id, "reception", "mechanic"),
      () => removeMember(s.asOwner, id, "mechanic"),
      () => handOverShop(s.asOwner, id, "admin"),
    ])
      expect(
        changed(
          await act().then(
            () => "done",
            (e) => e,
          ),
        ),
      ).toEqual({
        row: "member",
        now: "gone",
      });
  });

  it("with another role: changing or removing says the role it has now, in their form", async () => {
    const s = await shop();
    const id = await member(s.id, "Ñ Cambió Rol", "mechanic");
    await owner.query("UPDATE memberships SET role = 'admin' WHERE id = $1", [
      id,
    ]);
    for (const act of [
      () => changeRole(s.asOwner, id, "reception", "mechanic"),
      () => removeMember(s.asOwner, id, "mechanic"),
    ])
      expect(
        changed(
          await act().then(
            () => "done",
            (e) => e,
          ),
        ),
      ).toEqual({
        row: "member",
        now: "role",
        name: "Ñ Cambió Rol",
        role: "admin",
        roleForm: "feminine",
      });
    // Nothing was applied on top of the change.
    const {
      rows: [m],
    } = await owner.query("SELECT role FROM memberships WHERE id = $1", [id]);
    expect(m.role).toBe("admin");
  });

  // The hand-over's dialog never shows that person's role: what it promises still holds.
  it("a hand-over to someone whose role changed: they get the shop, as the dialog said", async () => {
    const s = await shop();
    const id = await member(s.id, "Ñ Recibe", "mechanic");
    await owner.query("UPDATE memberships SET role = 'admin' WHERE id = $1", [
      id,
    ]);
    await handOverShop(s.asOwner, id, "admin");
    const { rows } = await owner.query(
      "SELECT role FROM memberships WHERE id = $1",
      [id],
    );
    expect(rows).toEqual([{ role: "owner" }]);
  });

  // A role that acts on no one is refused before anything about the member is read.
  it("a mechanic's request is refused for the role, never told what changed", async () => {
    const s = await shop();
    const target = await member(s.id, "Ñ Colega", "reception");
    const actor = await member(s.id, "Ñ Mecánica", "mechanic");
    const {
      rows: [me],
    } = await owner.query("SELECT profile_id FROM memberships WHERE id = $1", [
      actor,
    ]);
    const asMechanic: ShopContext = {
      profileId: me.profile_id,
      shopId: s.id,
      role: "mechanic",
    };
    for (const act of [
      () => changeRole(asMechanic, target, "mechanic", "admin"),
      () => removeMember(asMechanic, target, "admin"),
    ])
      expect(
        await act().then(
          () => "done",
          (e) => e,
        ),
      ).toBeInstanceOf(ForbiddenError);
  });

  it("as shown: the action applies", async () => {
    const s = await shop();
    const id = await member(s.id, "Ñ Igual", "mechanic");
    await changeRole(s.asOwner, id, "reception", "mechanic");
    await removeMember(s.asOwner, id, "reception");
    const { rowCount } = await owner.query(
      "SELECT 1 FROM memberships WHERE id = $1",
      [id],
    );
    expect(rowCount).toBe(0);
  });
});
