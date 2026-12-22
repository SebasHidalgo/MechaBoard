import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, describe, expect, it } from "vitest";
import type { ShopContext } from "@/server/db";
import { newProfile } from "./support/profiles";
import { shopWithOwner } from "../support/shops";
import { ForbiddenError, type Role } from "@/shared/permissions";
import { updateShop } from "@/server/modules/shops/admin";
import { rollback } from "./support/rollback";

// The shop's details in Ajustes: owners and admins edit them, every change is in the history.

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

const details = { name: "Taller Ñ Datos", canton: "103", phone: "2222-3333" };

async function shopWith(
  role: Role,
): Promise<ShopContext & { ownerId: string }> {
  const ownerId = randomUUID();
  profiles.push(ownerId);
  await newProfile(ownerId, "Ñ dueña datos");
  const s = await shopWithOwner(ownerId, details);
  shops.push(s.id);
  if (role === "owner")
    return { profileId: ownerId, shopId: s.id, role, ownerId };
  const id = randomUUID();
  profiles.push(id);
  await newProfile(id, `Ñ ${role}`);
  await owner.query(
    "INSERT INTO memberships (shop_id, profile_id, role) VALUES ($1, $2, $3)",
    [s.id, id, role],
  );
  return { profileId: id, shopId: s.id, role, ownerId };
}

const stored = async (id: string) =>
  (
    await owner.query("SELECT name, canton, phone FROM shops WHERE id = $1", [
      id,
    ])
  ).rows[0];
const records = async (id: string) =>
  (
    await owner.query(
      "SELECT action, actor_id, detail FROM membership_events WHERE shop_id = $1 AND action = 'shop.updated' ORDER BY seq",
      [id],
    )
  ).rows;

describe("the shop's details", () => {
  it.each(["owner", "admin"] as const)(
    "are edited by an %s, validated, and recorded with what changed",
    async (role) => {
      const ctx = await shopWith(role);
      await updateShop(ctx, {
        name: "  Taller Ñ Nuevo  ",
        canton: "301",
        phone: "8888 7777",
      });
      expect(await stored(ctx.shopId)).toEqual({
        name: "Taller Ñ Nuevo",
        canton: "301",
        phone: "8888-7777",
      });
      // Only the phone changes: one record naming only the phone. No change: no record.
      await updateShop(ctx, {
        name: "Taller Ñ Nuevo",
        canton: "301",
        phone: "2551-0000",
      });
      await updateShop(ctx, {
        name: "Taller Ñ Nuevo",
        canton: "301",
        phone: "2551-0000",
      });
      expect(await records(ctx.shopId)).toEqual([
        {
          action: "shop.updated",
          actor_id: ctx.profileId,
          detail: "name,canton,phone",
        },
        { action: "shop.updated", actor_id: ctx.profileId, detail: "phone" },
      ]);
    },
  );

  it.each(["reception", "mechanic"] as const)(
    "are read-only for %s, at the server and in the database",
    async (role) => {
      const ctx = await shopWith(role);
      await expect(updateShop(ctx, details)).rejects.toBeInstanceOf(
        ForbiddenError,
      );
      const c = await member.connect();
      try {
        await c.query("BEGIN");
        await c.query(
          "SELECT set_config('app.shop_id', $1, true), set_config('app.profile_id', $2, true)",
          [ctx.shopId, ctx.profileId],
        );
        await c.query("SET LOCAL ROLE app_user");
        await expect(
          c.query("UPDATE shops SET name = 'Otro' WHERE id = $1", [ctx.shopId]),
        ).rejects.toThrow(/shop_edit_not_allowed/);
      } finally {
        await rollback(c);
      }
      expect(await stored(ctx.shopId)).toEqual(details);
    },
  );

  // As creating one (app.create_shop): the database holds the form's rules for an edit too.
  it.each([
    ["an empty name", { name: "" }],
    ["a name with spaces around it", { name: " Taller Ñ " }],
    ["a name past 120 characters", { name: "Ñ".repeat(121) }],
    ["a phone not written as the form stores it", { phone: "22223333" }],
    ["a phone that is not Costa Rican", { phone: "1234-5678" }],
  ])(
    "refuses %s, written straight to the table by an owner",
    async (_, change) => {
      const ctx = await shopWith("owner");
      const [column, value] = Object.entries(change)[0];
      const c = await member.connect();
      try {
        await c.query("BEGIN");
        await c.query(
          "SELECT set_config('app.shop_id', $1, true), set_config('app.profile_id', $2, true)",
          [ctx.shopId, ctx.profileId],
        );
        await c.query("SET LOCAL ROLE app_user");
        await expect(
          c.query(`UPDATE shops SET ${column} = $2 WHERE id = $1`, [
            ctx.shopId,
            value,
          ]),
        ).rejects.toMatchObject({ code: "23514" });
      } finally {
        await rollback(c);
      }
    },
  );

  it("refuses a bad phone or canton", async () => {
    const ctx = await shopWith("owner");
    await expect(
      updateShop(ctx, { ...details, phone: "123" }),
    ).rejects.toThrow();
    await expect(
      updateShop(ctx, { ...details, canton: "999" }),
    ).rejects.toThrow();
    expect(await stored(ctx.shopId)).toEqual(details);
  });
});

// «¿Este fijo tiene WhatsApp?» (F2-J3): a landline's own mark, held to the line by the server and the database.
describe("the shop's landline WhatsApp", () => {
  const mark = async (id: string) =>
    (
      await owner.query(
        "SELECT phone, landline_whatsapp FROM shops WHERE id = $1",
        [id],
      )
    ).rows[0];
  const asOwner = async (ctx: ShopContext, sql: string) => {
    const c = await member.connect();
    try {
      await c.query("BEGIN");
      await c.query(
        "SELECT set_config('app.shop_id', $1, true), set_config('app.profile_id', $2, true)",
        [ctx.shopId, ctx.profileId],
      );
      await c.query("SET LOCAL ROLE app_user");
      await c.query(sql, [ctx.shopId]);
      await c.query("COMMIT");
    } catch (e) {
      await c.query("ROLLBACK").catch(() => {});
      throw e;
    } finally {
      c.release();
    }
  };

  it("keeps the mark on a landline, and records it", async () => {
    const ctx = await shopWith("owner");
    await updateShop(ctx, { ...details, landlineWhatsapp: true });
    expect(await mark(ctx.shopId)).toEqual({
      phone: "2222-3333",
      landline_whatsapp: true,
    });
    expect((await records(ctx.shopId)).at(-1)).toMatchObject({
      detail: "whatsapp",
    });
  });

  it("drops the mark sent with a mobile, at the server", async () => {
    const ctx = await shopWith("admin");
    // The database's clearing off, its CHECK alone left: a mark sent with a mobile would be refused.
    await owner.query("ALTER TABLE shops DISABLE TRIGGER shops_line");
    try {
      await updateShop(ctx, {
        ...details,
        phone: "8888-7777",
        landlineWhatsapp: true,
      });
    } finally {
      await owner.query("ALTER TABLE shops ENABLE TRIGGER shops_line");
    }
    expect(await mark(ctx.shopId)).toEqual({
      phone: "8888-7777",
      landline_whatsapp: false,
    });
  });

  it("is cleared by the database once the phone is no landline, whoever writes", async () => {
    const ctx = await shopWith("owner");
    await asOwner(
      ctx,
      "UPDATE shops SET landline_whatsapp = true WHERE id = $1",
    );
    expect((await mark(ctx.shopId)).landline_whatsapp).toBe(true);
    await asOwner(ctx, "UPDATE shops SET phone = '8888-7777' WHERE id = $1");
    expect((await mark(ctx.shopId)).landline_whatsapp).toBe(false);
    await asOwner(
      ctx,
      "UPDATE shops SET landline_whatsapp = true WHERE id = $1",
    );
    expect((await mark(ctx.shopId)).landline_whatsapp).toBe(false);
  });
});
