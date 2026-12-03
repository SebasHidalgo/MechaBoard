import { createHash, randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { localRuntimeUrl } from "../../tools/db/runtime-role.mjs";

// The jobs that once ran as the owner, each now a SECURITY DEFINER function (docs/tenancy.md).

const owner = new pg.Pool({ connectionString: process.env.DIRECT_URL });
const runtime = new pg.Pool({
  connectionString: localRuntimeUrl(process.env.DIRECT_URL!),
});
const shops: string[] = [];
const profiles: string[] = [];
afterAll(async () => {
  await owner.query("DELETE FROM shops WHERE id = ANY($1)", [shops]);
  await owner.query("DELETE FROM profiles WHERE id = ANY($1)", [profiles]);
  await Promise.all([owner.end(), runtime.end()]);
});

const hash = (token: string) =>
  createHash("sha256").update(token).digest("hex");
async function person(email: string | null = null) {
  const id = randomUUID();
  profiles.push(id);
  await owner.query(
    "INSERT INTO profiles (id, name, email) VALUES ($1, 'Ñ funciones', $2)",
    [id, email],
  );
  return id;
}

// One committed transaction on the runtime connection: the rows, or the refusal's SQLSTATE.
async function call(
  role: string,
  profile: string | null,
  sql: string,
  params: unknown[] = [],
) {
  const c = await runtime.connect();
  try {
    await c.query("BEGIN");
    if (role !== "mechaboard_runtime") await c.query(`SET LOCAL ROLE ${role}`);
    if (profile)
      await c.query("SELECT set_config('app.profile_id', $1, true)", [profile]);
    const rows = (await c.query(sql, params)).rows;
    await c.query("COMMIT");
    return rows;
  } catch (e) {
    await c.query("ROLLBACK");
    return (e as { code?: string }).code;
  } finally {
    c.release();
  }
}
const createShop = (
  who: string | null,
  name: string,
  canton = "103",
  phone = "2222-3333",
  role = "app_self",
) =>
  call(role, who, "SELECT app.create_shop($1, $2, $3) AS id", [
    name,
    canton,
    phone,
  ]);
const offer = (who: string | null, h: string, role = "app_self") =>
  call(role, who, "SELECT * FROM app.invitation_offer($1)", [h]);
const accept = (
  who: string | null,
  h: string,
  email: string | null = null,
  role = "app_self",
) => call(role, who, "SELECT * FROM app.accept_invitation($1, $2)", [h, email]);

const OTHERS = ["mechaboard_runtime", "app_user", "app_pilot"];

describe("app.create_shop", () => {
  it("makes the shop with the caller as its owner, and nothing else", async () => {
    const me = await person();
    const rows = (await createShop(me, "  Taller Ñ Función  ")) as {
      id: string;
    }[];
    shops.push(rows[0].id);
    const made = await owner.query(
      `SELECT s.name, s.canton, s.phone, m.profile_id, m.role::text AS role
       FROM shops s JOIN memberships m ON m.shop_id = s.id WHERE s.id = $1`,
      [rows[0].id],
    );
    expect(made.rows).toEqual([
      {
        name: "Taller Ñ Función",
        canton: "103",
        phone: "2222-3333",
        profile_id: me,
        role: "owner",
      },
    ]);
  });

  it.each([
    ["a name of blanks only", "   ", "103", "2222-3333"],
    ["a name too long", "Ñ".repeat(121), "103", "2222-3333"],
    ["no name", null, "103", "2222-3333"],
    ["a canton that is not a code", "Taller Ñ", "San José", "2222-3333"],
    ["a phone not in 0000-0000", "Taller Ñ", "103", "22223333"],
    ["a phone that is no Costa Rican number", "Taller Ñ", "103", "1222-3333"],
  ])("refuses %s, making nothing", async (_, name, canton, phone) => {
    const me = await person();
    expect(await createShop(me, name as string, canton, phone)).toBe("MB012");
    const owned = await owner.query(
      "SELECT 1 FROM memberships WHERE profile_id = $1",
      [me],
    );
    expect(owned.rowCount).toBe(0);
  });

  // newShopSchema counts UTF-16 units: one emoji is two, a name the app accepts.
  it("never refuses a name the app accepts: one emoji", async () => {
    const rows = (await createShop(await person(), "🔧")) as { id: string }[];
    shops.push(rows[0].id);
    expect(rows[0].id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("refuses a context with no person", async () => {
    expect(await createShop(null, "Taller Ñ")).toBe("MB011");
  });

  it("refuses a person with no profile yet", async () => {
    expect(await createShop(randomUUID(), "Taller Ñ")).toBe("23503");
  });

  it("no longer limits how many shops one person owns", async () => {
    const me = await person();
    for (let n = 0; n < 4; n++)
      shops.push(
        ((await createShop(me, `Taller Ñ ${n}`)) as { id: string }[])[0].id,
      );
    expect(shops.length).toBeGreaterThanOrEqual(4);
  });

  it.each(OTHERS)("is refused to %s", async (role) => {
    expect(
      await createShop(await person(), "Taller Ñ", "103", "2222-3333", role),
    ).toBe("42501");
  });
});

describe("an invitation's offer and its acceptance", () => {
  let shop = "";
  let inviter = "";
  // An invitation of the shop, written as the owner; its token is returned.
  async function invitation(
    fields: { email?: string; role?: string; days?: number } = {},
  ) {
    const token = randomUUID();
    await owner.query(
      `INSERT INTO invitations (shop_id, role, email, token_hash, invited_by, created_at, expires_at)
       VALUES ($1, $2, $3, $4, $5, now() - interval '8 days', now() + make_interval(days => $6))`,
      [
        shop,
        fields.role ?? "mechanic",
        fields.email ?? null,
        hash(token),
        inviter,
        fields.days ?? 7,
      ],
    );
    return token;
  }
  beforeAll(async () => {
    inviter = await person();
    shop = (
      (await createShop(inviter, "Taller Ñ Invitaciones")) as { id: string }[]
    )[0].id;
    shops.push(shop);
  });

  it("offers the shop and the role, to a person with the link", async () => {
    const token = await invitation({ email: "ofrecida@example.com" });
    expect(await offer(await person(), hash(token))).toEqual([
      {
        problem: null,
        shop,
        shop_name: "Taller Ñ Invitaciones",
        invited_role: "mechanic",
        invitee_email: "ofrecida@example.com",
      },
    ]);
  });

  it("accepts it once: the caller joins with the invitation's role", async () => {
    const token = await invitation({ role: "reception" });
    const me = await person();
    expect(await accept(me, hash(token))).toEqual([{ problem: null, shop }]);
    const joined = await owner.query(
      "SELECT role::text AS role FROM memberships WHERE shop_id = $1 AND profile_id = $2",
      [shop, me],
    );
    expect(joined.rows).toEqual([{ role: "reception" }]);
    const used = await owner.query(
      "SELECT accepted_by FROM invitations WHERE token_hash = $1",
      [hash(token)],
    );
    expect(used.rows).toEqual([{ accepted_by: me }]);
    expect(await accept(await person(), hash(token))).toEqual([
      { problem: "used", shop: null },
    ]);
    expect(await offer(await person(), hash(token))).toMatchObject([
      { problem: "used" },
    ]);
  });

  it.each([
    ["an unknown link", async () => hash(randomUUID()), "not_found"],
    ["a hash that is not one", async () => "nope", "not_found"],
    ["no hash", async () => null, "not_found"],
    [
      "an expired link",
      async (): Promise<string> => hash(await invitation({ days: -1 })),
      "expired",
    ],
  ] as [string, () => Promise<string | null>, string][])(
    "answers %s with its problem, changing nothing",
    async (_, link, problem) => {
      const h = (await link()) as string;
      const me = await person();
      expect(await offer(me, h)).toMatchObject([{ problem }]);
      expect(await accept(me, h)).toEqual([{ problem, shop: null }]);
      const joined = await owner.query(
        "SELECT 1 FROM memberships WHERE profile_id = $1",
        [me],
      );
      expect(joined.rowCount).toBe(0);
    },
  );

  it("answers a revoked link as revoked", async () => {
    const token = await invitation();
    await owner.query(
      "UPDATE invitations SET revoked_at = now(), revoked_by = $2 WHERE token_hash = $1",
      [hash(token), inviter],
    );
    expect(await accept(await person(), hash(token))).toEqual([
      { problem: "revoked", shop: null },
    ]);
  });

  it("answers a link a resend replaced as replaced, and offers the new one", async () => {
    const token = await invitation({ email: "reemplazo@example.com" });
    const inv = await owner.query(
      "SELECT id FROM invitations WHERE token_hash = $1",
      [hash(token)],
    );
    const newer = hash(randomUUID());
    // The first email, then a resend's, each sent: the invitation takes the newer link.
    for (const h of [hash(token), newer]) {
      const e = await owner.query(
        "INSERT INTO invitation_emails (shop_id, invitation_id, token_hash) VALUES ($1, $2, $3) RETURNING id",
        [shop, inv.rows[0].id, h],
      );
      await owner.query(
        "UPDATE invitation_emails SET status = 'sent' WHERE id = $1",
        [e.rows[0].id],
      );
    }
    const me = await person();
    expect(await offer(me, hash(token))).toMatchObject([
      { problem: "replaced" },
    ]);
    expect(await accept(me, hash(token))).toEqual([
      { problem: "replaced", shop: null },
    ]);
    expect(await offer(me, newer)).toMatchObject([{ problem: null, shop }]);
  });

  it("keeps an email invitation for its address: another account is refused", async () => {
    const token = await invitation({ email: "solo@example.com" });
    expect(
      await accept(await person(), hash(token), "otra@example.com"),
    ).toEqual([{ problem: "wrong_account", shop: null }]);
    expect(await accept(await person(), hash(token), null)).toEqual([
      { problem: "wrong_account", shop: null },
    ]);
    expect(
      await accept(await person(), hash(token), "  SOLO@example.com "),
    ).toEqual([{ problem: null, shop }]);
  });

  it("refuses a member of the shop already", async () => {
    const token = await invitation();
    expect(await accept(inviter, hash(token))).toEqual([
      { problem: "already_member", shop: null },
    ]);
  });

  // The server sends such a person to the name step first; the database alone refuses too, and keeps the link open.
  it("refuses a person with no profile yet, leaving the invitation unused", async () => {
    const token = await invitation();
    expect(await accept(randomUUID(), hash(token))).toBe("23503");
    expect(await offer(await person(), hash(token))).toMatchObject([
      { problem: null, shop },
    ]);
  });

  it("refuses a context with no person", async () => {
    const token = await invitation();
    expect(await offer(null, hash(token))).toBe("MB011");
    expect(await accept(null, hash(token))).toBe("MB011");
  });

  it.each(OTHERS)("is refused to %s", async (role) => {
    const token = await invitation();
    expect(await offer(await person(), hash(token), role)).toBe("42501");
    expect(await accept(await person(), hash(token), null, role)).toBe("42501");
  });
});

describe("the pilot form's quota", () => {
  const ip = `test-${randomUUID()}`;
  afterAll(() =>
    owner.query("DELETE FROM pilot_requests WHERE ip_hash = $1", [ip]),
  );
  const since = (
    role: string,
    h: string | null,
    at: string | null = "1970-01-01",
  ) =>
    call(role, null, "SELECT app.pilot_requests_since($1, $2) AS n", [h, at]);

  it("counts one IP hash's requests since a moment, and says nothing else of them", async () => {
    await owner.query(
      `INSERT INTO pilot_requests (name, shop, whatsapp, mechanics, consent_at, privacy_version, ip_hash)
       VALUES ('Ñ', 'Ñ', '8123-4567', '1-2', now(), 'test', $1), ('Ñ', 'Ñ', '8123-4567', '1-2', now(), 'test', $1)`,
      [ip],
    );
    expect(await since("app_pilot", ip)).toEqual([{ n: 2 }]);
    expect(await since("app_pilot", ip, "2999-01-01")).toEqual([{ n: 0 }]);
  });

  it.each([
    ["no hash", null, "1970-01-01"],
    ["no moment", "x", null],
    ["a hash far too long", "x".repeat(200), "1970-01-01"],
  ])("refuses %s", async (_, h, at) => {
    expect(await since("app_pilot", h, at)).toBe("MB012");
  });

  it.each(["mechaboard_runtime", "app_user", "app_self"])(
    "is refused to %s",
    async (role) => {
      expect(await since(role, ip)).toBe("42501");
    },
  );
});
