import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  account,
  admin,
  cleanUp,
  hash,
  owner,
  shopInvitation,
} from "./support/contexts";
import { rollback } from "./support/rollback";

// The registration page's actions, as a browser posts them (src/app/(app)/registro/actions.ts).
const fake = vi.hoisted(() => ({
  user: null as { id: string; email?: string } | null,
  set: new Map<string, string>(),
  sent: [] as string[],
}));
vi.mock("@/server/auth/session", async (original) => ({
  ...(await original<typeof import("@/server/auth/session")>()),
  currentUser: async () => fake.user,
}));
vi.mock("@/server/auth/send-code", async (original) => ({
  ...(await original<typeof import("@/server/auth/send-code")>()),
  sendCodeTo: async (address: string) => {
    fake.sent.push(address);
    return 1_000;
  },
}));
vi.mock("next/headers", () => ({
  headers: async () =>
    new Headers({ host: "mechaboard.test", "next-action": "test" }),
  cookies: async () => ({
    get: (name: string) =>
      fake.set.has(name) ? { name, value: fake.set.get(name) } : undefined,
    set: (name: string, value: string) => fake.set.set(name, value),
    delete: () => {},
  }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

const { openRegisteredShop, registrationCode, saveRegistrationName } =
  await import("@/app/(app)/registro/actions");
const { saveName } = await import("@/app/(app)/actions");
const { acceptPendingAction } = await import("@/app/(app)/sin-taller/actions");
const { CODE_COOKIE, heldCode } = await import("@/server/auth/code-step");
const { shopWithOwner } = await import("../support/shops");

afterAll(cleanUp);
beforeEach(() => {
  fake.user = null;
  fake.set.clear();
  fake.sent = [];
});

const mail = () => `abre-${randomUUID()}@prueba.cr`;
const form = (fields: Record<string, string>) => {
  const f = new FormData();
  f.set("formToken", randomUUID());
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};
// Where a redirect sends the browser.
const landing = async (p: Promise<unknown>) => {
  const e = (await p.catch((x: unknown) => x)) as { digest?: string };
  return String(e.digest).split(";")[2];
};
const shopFields = {
  name: "Taller Ñandú",
  canton: "103",
  phone: "2222-3333",
};

describe("the code from a shop invitation's link", () => {
  it("goes to the invitation's address, held masked, and on to the code page", async () => {
    const to = mail();
    const inv = await shopInvitation(await admin(), to);
    expect(await landing(registrationCode(form({ token: inv.token })))).toBe(
      `/entrar/codigo?next=${encodeURIComponent(`/registro/${inv.token}`)}`,
    );
    expect(fake.sent).toEqual([to]);
    expect(heldCode(fake.set.get(CODE_COOKIE))).toMatchObject({
      email: to,
      masked: true,
    });
  });

  it("asks nothing of Auth for a link that offers nothing: the page says why", async () => {
    expect(await landing(registrationCode(form({ token: "nada" })))).toBe(
      "/registro/nada",
    );
    expect(fake.sent).toEqual([]);
  });
});

describe("Sus datos", () => {
  it("makes a profile for the person the invitation is for, and back to the page", async () => {
    const to = mail();
    const inv = await shopInvitation(await admin(), to);
    fake.user = { id: await account(to), email: to };
    expect(
      await landing(
        saveRegistrationName(form({ token: inv.token, name: "Marta Ñúñez" })),
      ),
    ).toBe(`/registro/${inv.token}`);
    const { rows } = await owner.query(
      "SELECT name, email FROM profiles WHERE id = $1",
      [fake.user.id],
    );
    expect(rows).toEqual([{ name: "Marta Ñúñez", email: to }]);
  });

  it("makes none for anyone else: an account without an invitation keeps only its address (R2)", async () => {
    const inv = await shopInvitation(await admin(), mail());
    const other = mail();
    fake.user = { id: await account(other), email: other };
    await landing(
      saveRegistrationName(form({ token: inv.token, name: "Carla Ñ" })),
    );
    await landing(saveRegistrationName(form({ name: "Carla Ñ" })));
    const { rows } = await owner.query("SELECT 1 FROM profiles WHERE id = $1", [
      fake.user.id,
    ]);
    expect(rows).toEqual([]);
  });
});

describe("Su taller", () => {
  it("opens it, remembers it and lands in it with the welcome note", async () => {
    const to = mail();
    const inv = await shopInvitation(await admin(), to);
    fake.user = { id: await account(to, { name: "Marta Ñúñez" }), email: to };
    const to2 = await landing(
      openRegisteredShop(form({ token: inv.token, ...shopFields })),
    );
    const shop = fake.set.get("mechaboard_shop");
    expect(to2).toBe(`/app?creado=${shop}`);
    const { rows } = await owner.query(
      "SELECT role FROM memberships WHERE shop_id = $1 AND profile_id = $2",
      [shop, fake.user.id],
    );
    expect(rows).toEqual([{ role: "owner" }]);
  });

  it("lands on the app page the person was going to, with the welcome note; any other next means /app", async () => {
    const to = mail();
    const inv = await shopInvitation(await admin(), to);
    fake.user = { id: await account(to, { name: "Marta Ñúñez" }), email: to };
    const to2 = await landing(
      openRegisteredShop(
        form({ token: inv.token, ...shopFields, next: "/app/perfil?x=1" }),
      ),
    );
    expect(to2).toBe(
      `/app/perfil?x=1&creado=${fake.set.get("mechaboard_shop")}`,
    );
    for (const next of ["/sin-taller", "/registro", "https://evil.example/"]) {
      const again = mail();
      const inv2 = await shopInvitation(await admin(), again);
      fake.user = {
        id: await account(again, { name: "Marta Ñúñez" }),
        email: again,
      };
      expect(
        await landing(
          openRegisteredShop(form({ token: inv2.token, ...shopFields, next })),
        ),
      ).toMatch(/^\/app\?creado=[\w-]+$/);
    }
  });

  it("without a link, opens the person's own invitation (from the page for people without a shop)", async () => {
    const to = mail();
    await shopInvitation(await admin(), to);
    fake.user = { id: await account(to, { name: "Marta Ñúñez" }), email: to };
    expect(await landing(openRegisteredShop(form(shopFields)))).toMatch(
      /^\/app\?creado=/,
    );
  });

  it("a link used meanwhile goes back to the page, which says so", async () => {
    const to = mail();
    const inv = await shopInvitation(await admin(), to);
    fake.user = { id: await account(to, { name: "Marta Ñúñez" }), email: to };
    await landing(
      openRegisteredShop(form({ token: inv.token, ...shopFields })),
    );
    expect(
      await landing(
        openRegisteredShop(form({ token: inv.token, ...shopFields })),
      ),
    ).toBe(`/registro/${inv.token}`);
  });

  it("another change holding the person's account says so, and opens nothing", async () => {
    const to = mail();
    const inv = await shopInvitation(await admin(), to);
    fake.user = { id: await account(to, { name: "Marta Ñúñez" }), email: to };
    const holder = await owner.connect();
    await holder.query("BEGIN");
    await holder.query("SELECT 1 FROM profiles WHERE id = $1 FOR UPDATE", [
      fake.user.id,
    ]);
    try {
      expect(
        await openRegisteredShop(form({ token: inv.token, ...shopFields })),
      ).toMatchObject({
        ok: false,
        error:
          "Hay otro cambio en curso en su cuenta. Intente de nuevo en unos segundos.",
      });
    } finally {
      await rollback(holder);
    }
    const { rows } = await owner.query(
      "SELECT used_at FROM shop_invitations WHERE id = $1",
      [inv.id],
    );
    expect(rows).toEqual([{ used_at: null }]);
  });
});

describe("the name step of a team link", () => {
  it("makes a profile only on the way to a usable team link; an unusable one says why on its page", async () => {
    const ownerId = await account(mail(), { name: "Dueña Ñ" });
    const shop = await shopWithOwner(ownerId, shopFields);
    const token = randomUUID();
    await owner.query(
      "INSERT INTO invitations (shop_id, role, token_hash, invited_by) VALUES ($1, 'mechanic', $2, $3)",
      [shop.id, hash(token), ownerId],
    );
    const me = mail();
    fake.user = { id: await account(me), email: me };
    expect(
      await landing(saveName(form({ name: "Luis Ñ", next: "/app" }))),
    ).toBe("/sin-taller");
    expect(
      await landing(
        saveName(form({ name: "Luis Ñ", next: "/invitacion/no-existe" })),
      ),
    ).toBe("/invitacion/no-existe");
    const none = await owner.query("SELECT 1 FROM profiles WHERE id = $1", [
      fake.user.id,
    ]);
    expect(none.rows).toEqual([]);
    expect(
      await landing(
        saveName(form({ name: "Luis Ñ", next: `/invitacion/${token}` })),
      ),
    ).toBe(`/invitacion/${token}`);
    const made = await owner.query("SELECT name FROM profiles WHERE id = $1", [
      fake.user.id,
    ]);
    expect(made.rows).toEqual([{ name: "Luis Ñ" }]);
  });
});

describe("a team invitation found by the person's address (amendment 4)", () => {
  async function invitedTo(address: string) {
    const ownerId = await account(mail(), { name: "Dueña Ñ" });
    const shop = await shopWithOwner(ownerId, shopFields);
    const { rows } = await owner.query<{ id: string }>(
      `INSERT INTO invitations (shop_id, role, email, token_hash, invited_by)
       VALUES ($1, 'mechanic', $2, $3, $4) RETURNING id`,
      [shop.id, address, hash(randomUUID()), ownerId],
    );
    return { shopId: shop.id, id: rows[0].id };
  }

  it("asks the name first when there is none, then joins without the link", async () => {
    const me = mail();
    const inv = await invitedTo(me);
    fake.user = { id: await account(me), email: me };
    expect(
      await acceptPendingAction(form({ invitation: inv.id })),
    ).toMatchObject({ ok: false, fieldErrors: { name: expect.any(String) } });
    expect(
      await landing(
        acceptPendingAction(form({ invitation: inv.id, name: "Luis Ñ" })),
      ),
    ).toBe("/app");
    expect(fake.set.get("mechaboard_shop")).toBe(inv.shopId);
  });

  it("joins and goes on to the page the person was going to; never back to the page without a shop", async () => {
    const me = mail();
    const inv = await invitedTo(me);
    fake.user = { id: await account(me, { name: "Luis Ñ" }), email: me };
    expect(
      await landing(
        acceptPendingAction(
          form({ invitation: inv.id, next: "/app/ajustes/equipo" }),
        ),
      ),
    ).toBe("/app/ajustes/equipo");
    const other = mail();
    const inv2 = await invitedTo(other);
    fake.user = { id: await account(other, { name: "Ana Ñ" }), email: other };
    expect(
      await landing(
        acceptPendingAction(form({ invitation: inv2.id, next: "/sin-taller" })),
      ),
    ).toBe("/app");
  });

  it("never for an invitation to another address: no profile, no membership", async () => {
    const inv = await invitedTo(mail());
    const other = mail();
    fake.user = { id: await account(other), email: other };
    expect(
      await acceptPendingAction(form({ invitation: inv.id, name: "Carla Ñ" })),
    ).toMatchObject({ ok: false, tone: "warning" });
    const { rows } = await owner.query(
      "SELECT (SELECT count(*) FROM profiles WHERE id = $1)::int AS p, (SELECT count(*) FROM memberships WHERE profile_id = $1)::int AS m",
      [fake.user.id],
    );
    expect(rows).toEqual([{ p: 0, m: 0 }]);
  });
});
