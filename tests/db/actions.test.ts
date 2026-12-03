import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Role } from "@/shared/permissions";

// The email is the e2e fake: an address starting "no-llega" fails.

type FakeSession = {
  ctx: { profileId: string; shopId: string; role: Role };
  person: { name: string; email?: string; roleForm: null };
  active: { shopId: string; shopName: string; role: Role };
  memberships: { shopId: string; shopName: string; role: Role }[];
};
const fake = vi.hoisted(() => ({
  session: null as FakeSession | null,
  deleted: [] as string[],
  set: [] as [string, string][],
}));
vi.mock("@/server/auth/session", async (original) => {
  const real = await original<typeof import("@/server/auth/session")>();
  const { redirect } = await import("next/navigation");
  return {
    ...real,
    currentUser: async () =>
      fake.session ? { id: fake.session.ctx.profileId } : null,
    requireShopSession: async () =>
      fake.session ?? redirect("/entrar?next=/app"),
  };
});
vi.mock("next/headers", () => ({
  headers: async () =>
    // The page's scripts post with Next-Action; a form posted without them is redirected.
    new Headers({
      host: "mechaboard.test",
      "x-forwarded-proto": "https",
      "next-action": "test",
    }),
  cookies: async () => ({
    get: () => undefined,
    set: (name: string, value: string) => fake.set.push([name, value]),
    delete: (name: string) => fake.deleted.push(name),
  }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
process.env.PILOT_FAKE = "1";
// The invitation email as sent; the link comes from APP_URL, never from the request (mechaboard.test).
const mailed = vi.hoisted(() => [] as { to: string; link: string }[]);
vi.mock("@/server/email/invitation", async (original) => {
  const real = await original<typeof import("@/server/email/invitation")>();
  return {
    ...real,
    sendInvitationEmail: async (
      m: Parameters<typeof real.sendInvitationEmail>[0],
    ) => {
      mailed.push({ to: m.to, link: m.link });
      return real.sendInvitationEmail(m);
    },
  };
});
process.env.APP_URL = "https://www.mechaboard.com";

const { createShop } = await import("@/app/(app)/actions");
const { updateShopAction } = await import("@/app/(app)/app/ajustes/actions");
const team = await import("@/app/(app)/app/ajustes/equipo/actions");
const { saveProfileAction } = await import("@/app/(app)/app/perfil/actions");
const { ensureProfile } = await import("@/server/modules/people/profile");
const { createShopWithOwner } = await import("@/server/modules/shops/create");
const { inviteMember } = await import("@/server/modules/shops/members");
const { STALE_PAGE } = await import("@/server/actions/build");

const db = new pg.Pool({ connectionString: process.env.DIRECT_URL });
const shops: string[] = [];
const profiles: string[] = [];
afterAll(async () => {
  await db.query("DELETE FROM shops WHERE id = ANY($1)", [shops]);
  await db.query("DELETE FROM profiles WHERE id = ANY($1)", [profiles]);
  await db.end();
});
beforeEach(() => {
  fake.session = null;
  fake.deleted = [];
  fake.set = [];
});

async function person(name: string) {
  const id = randomUUID();
  profiles.push(id);
  await ensureProfile(id, name);
  return id;
}

// A shop with its owner and an admin; signed in as `as`.
async function shop(as: "owner" | "admin" = "owner") {
  const ownerId = await person("Ñ dueña acciones");
  const adminId = await person("Ñ admin acciones");
  const s = await createShopWithOwner(ownerId, {
    name: "Taller Ñ Acciones",
    canton: "103",
    phone: "2222-3333",
  });
  shops.push(s.id);
  const {
    rows: [admin],
  } = await db.query(
    "INSERT INTO memberships (shop_id, profile_id, role) VALUES ($1, $2, 'admin') RETURNING id",
    [s.id, adminId],
  );
  const profileId = as === "owner" ? ownerId : adminId;
  const active = { shopId: s.id, shopName: "Taller Ñ Acciones", role: as };
  fake.session = {
    ctx: { profileId, shopId: s.id, role: as },
    person: { name: "Ñ dueña acciones", roleForm: null },
    active,
    memberships: [active],
  };
  return { id: s.id, ownerId, adminId, adminMembership: admin.id as string };
}

const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};
const roles = async (shopId: string) =>
  (
    await db.query(
      "SELECT profile_id, role::text FROM memberships WHERE shop_id = $1 ORDER BY profile_id",
      [shopId],
    )
  ).rows;
const emails = async (shopId: string) =>
  (
    await db.query(
      "SELECT status::text FROM invitation_emails WHERE shop_id = $1 ORDER BY sent_at",
      [shopId],
    )
  ).rows.map((r) => r.status);

describe("server actions, called directly", () => {
  it("hands the shop over: the other person owns it, the owner stays as chosen", async () => {
    const s = await shop();
    const answer = await team.handOverAction(
      form({
        shopId: s.id,
        membershipId: s.adminMembership,
        stayAs: "admin",
      }),
    );
    expect(answer).toEqual({ ok: true, data: null });
    expect(await roles(s.id)).toEqual(
      expect.arrayContaining([
        { profile_id: s.adminId, role: "owner" },
        { profile_id: s.ownerId, role: "admin" },
      ]),
    );
  });

  it("resends an email invitation with a fresh link", async () => {
    const s = await shop();
    const address = `reenvio+${randomUUID()}@example.com`;
    const invited = await inviteMember(fake.session!.ctx, "mechanic", address);
    const answer = await team.resendAction(
      form({ shopId: s.id, invitationId: invited.id }),
    );
    expect(answer).toEqual({ ok: true, data: { sent: address } });
    expect(await emails(s.id)).toEqual(["pending", "sent"]);
  });

  it("says a failed email send, and keeps the invitation for a retry", async () => {
    const s = await shop();
    const answer = await team.inviteAction(
      form({
        shopId: s.id,
        mode: "email",
        role: "mechanic",
        email: `no-llega+${randomUUID()}@example.com`,
      }),
    );
    expect(answer).toMatchObject({
      ok: false,
      error:
        "La invitación quedó creada, pero el correo no salió. Puede reintentar desde la lista.",
    });
    expect(await emails(s.id)).toEqual(["failed"]);
  });

  it("leaves the shop: out of it, the remembered shop forgotten, on to the next page", async () => {
    const s = await shop("admin");
    await expect(
      team.leaveAction(form({ shopId: s.id })),
    ).rejects.toMatchObject({
      digest: expect.stringContaining("/crear-taller?aviso="),
    });
    expect(await roles(s.id)).toEqual([
      { profile_id: s.ownerId, role: "owner" },
    ]);
    expect(fake.deleted).toEqual(["mechaboard_shop"]);
  });

  it("leaves the shop with one other left: that one is remembered, and on to /app", async () => {
    const s = await shop("admin");
    const other = await createShopWithOwner(s.adminId, {
      name: "Taller Ñ Otro",
      canton: "103",
      phone: "2222-3333",
    });
    shops.push(other.id);
    await expect(
      team.leaveAction(form({ shopId: s.id })),
    ).rejects.toMatchObject({
      digest: expect.stringContaining("/app?aviso="),
    });
    // Next renders /app with the action's own cookies: the shop has to be among them.
    expect(fake.set).toEqual([["mechaboard_shop", other.id]]);
    expect(fake.deleted).toEqual([]);
  });

  it("creating the first shop with next set to the step itself lands in /app with the note", async () => {
    const id = await person("Ñ primer taller");
    fake.session = {
      ctx: { profileId: id, shopId: randomUUID(), role: "owner" },
      person: { name: "Ñ primer taller", roleForm: null },
      active: { shopId: randomUUID(), shopName: "", role: "owner" },
      memberships: [],
    };
    const thrown = await createShop(
      form({
        name: "Taller Ñ Primero",
        canton: "103",
        phone: "2222-3333",
        next: "/crear-taller",
      }),
    ).catch((e: { digest?: string }) => e);
    const created = fake.set.find(([n]) => n === "mechaboard_shop")?.[1];
    shops.push(created!);
    expect(String((thrown as { digest?: string }).digest)).toContain(
      `/app?creado=${created}`,
    );
  });

  // No shop exists yet: what another change holds is the person's own account (their profile row).
  it("creating a shop while another change holds the person's account says so, and creates nothing", async () => {
    const id = await person("Ñ cuenta ocupada");
    fake.session = {
      ctx: { profileId: id, shopId: randomUUID(), role: "owner" },
      person: { name: "Ñ cuenta ocupada", roleForm: null },
      active: { shopId: randomUUID(), shopName: "", role: "owner" },
      memberships: [],
    };
    const holder = await db.connect();
    await holder.query("BEGIN");
    await holder.query("SELECT 1 FROM profiles WHERE id = $1 FOR UPDATE", [id]);
    try {
      expect(
        await createShop(
          form({ name: "Taller Ñ Ocupado", canton: "103", phone: "2222-3333" }),
        ),
      ).toMatchObject({
        ok: false,
        error:
          "Hay otro cambio en curso en su cuenta. Intente de nuevo en unos segundos.",
      });
    } finally {
      await holder.query("ROLLBACK");
      holder.release();
    }
    const owned = await db.query(
      "SELECT count(*)::int AS n FROM memberships WHERE profile_id = $1",
      [id],
    );
    expect(owned.rows[0].n).toBe(0);
  });

  it("refuses a page of another shop on every shop action, and changes nothing", async () => {
    const s = await shop();
    const invited = await inviteMember(
      fake.session!.ctx,
      "mechanic",
      `vieja+${randomUUID()}@example.com`,
    );
    const other = randomUUID();
    const before = await roles(s.id);
    const calls = {
      updateShopAction: () =>
        updateShopAction(
          form({
            shopId: other,
            name: "Otro",
            canton: "103",
            phone: "22223333",
          }),
        ),
      inviteAction: () =>
        team.inviteAction(
          form({ shopId: other, mode: "link", role: "mechanic" }),
        ),
      resendAction: () =>
        team.resendAction(form({ shopId: other, invitationId: invited.id })),
      revokeAction: () =>
        team.revokeAction(form({ shopId: other, invitationId: invited.id })),
      changeRoleAction: () =>
        team.changeRoleAction(
          form({
            shopId: other,
            membershipId: s.adminMembership,
            role: "mechanic",
          }),
        ),
      removeMemberAction: () =>
        team.removeMemberAction(
          form({ shopId: other, membershipId: s.adminMembership }),
        ),
      handOverAction: () =>
        team.handOverAction(
          form({
            shopId: other,
            membershipId: s.adminMembership,
            stayAs: "admin",
          }),
        ),
      leaveAction: () => team.leaveAction(form({ shopId: other })),
    };
    for (const [name, call] of Object.entries(calls))
      expect(await call(), name).toMatchObject({
        ok: false,
        error: STALE_PAGE,
        tone: "warning",
      });
    expect(await roles(s.id)).toEqual(before);
    expect(await emails(s.id)).toEqual(["pending"]);
  });

  it("sends a signed-out call to sign-in, for a session or a shop action", async () => {
    await expect(
      team.changeRoleAction(form({ shopId: randomUUID() })),
    ).rejects.toMatchObject({ digest: expect.stringContaining("/entrar") });
    await expect(
      saveProfileAction(form({ name: "Nadie" })),
    ).rejects.toMatchObject({ digest: expect.stringContaining("/entrar") });
    await expect(createShop(form({ name: "Nadie" }))).rejects.toMatchObject({
      digest: expect.stringContaining("/entrar?next=/crear-taller"),
    });
  });

  it("sends someone without a profile to the name step before reading the shop form", async () => {
    fake.session = { ctx: { profileId: randomUUID() } } as FakeSession;
    await expect(createShop(form({ name: "" }))).rejects.toMatchObject({
      digest: expect.stringContaining("/entrar/nombre?next=/crear-taller"),
    });
  });

  it("brings a form's field errors back, in the field's own words, with what was sent", async () => {
    const s = await shop();
    const sent = {
      shopId: s.id,
      name: "Taller Ñ",
      canton: "103",
      phone: "123",
    };
    const answer = await updateShopAction(form(sent));
    expect(answer).toEqual({
      ok: false,
      error: "Escriba los 8 dígitos del teléfono del taller.",
      fieldErrors: { phone: "Escriba los 8 dígitos del teléfono del taller." },
      values: sent,
    });
  });

  it("builds the invitation's link and its email from APP_URL, not the request's host", async () => {
    const s = await shop();
    const address = `enlace+${randomUUID()}@example.com`;
    const byEmail = await team.inviteAction(
      form({ shopId: s.id, mode: "email", role: "mechanic", email: address }),
    );
    expect(byEmail).toMatchObject({ ok: true });
    expect(mailed.find((m) => m.to === address)?.link).toMatch(
      /^https:\/\/www\.mechaboard\.com\/invitacion\/[\w-]+$/,
    );
    const byLink = await team.inviteAction(
      form({ shopId: s.id, mode: "link", role: "mechanic" }),
    );
    expect(byLink.ok && byLink.data.link).toMatch(
      /^https:\/\/www\.mechaboard\.com\/invitacion\/[\w-]+$/,
    );
  });

  // As sign-in: an address is at most 254 characters, at the action, in the module and in the table.
  it("refuses an address past 254 characters at its field, writing nothing", async () => {
    const s = await shop();
    const long = `${"a".repeat(243)}@example.com`;
    const answer = await team.inviteAction(
      form({ shopId: s.id, mode: "email", role: "mechanic", email: long }),
    );
    expect(answer).toMatchObject({
      ok: false,
      fieldErrors: {
        email: "Escriba un correo válido, por ejemplo nombre@gmail.com.",
      },
    });
    // Parsed before any database work: a refusal, never a write.
    expect(() =>
      inviteMember(
        { profileId: s.ownerId, shopId: s.id, role: "owner" },
        "mechanic",
        long,
      ),
    ).toThrow(/"maximum": 254/);
  });

  it("a refusal brings back what was sent too, without React's own fields", async () => {
    const s = await shop();
    const f = form({ shopId: s.id, mode: "email", role: "mechanic" });
    f.set("email", `no-llega+${randomUUID()}@example.com`);
    f.set("$ACTION_ID_abc", "");
    f.append("photo", new Blob(["x"]), "x.png");
    const answer = await team.inviteAction(f);
    expect(answer).toMatchObject({
      ok: false,
      values: {
        shopId: s.id,
        mode: "email",
        role: "mechanic",
        email: f.get("email"),
      },
    });
    expect(Object.keys(answer.ok ? {} : (answer.values ?? {}))).toEqual([
      "shopId",
      "mode",
      "role",
      "email",
    ]);
  });
});
