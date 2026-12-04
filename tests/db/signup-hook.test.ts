import { createHash, randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, describe, expect, it } from "vitest";
import {
  account,
  admin,
  as,
  cleanUp,
  hash,
  owner,
  shopInvitation,
} from "./support/contexts";
import { teamInvitation } from "./support/invitations";

// Auth's Before User Created hook: an account only for an invitation's address, or a team link the server just allowed (docs/tenancy.md, "Sign-in codes").
const adminUrl = new URL(
  process.env.TEST_ADMIN_URL ??
    "postgresql://postgres:postgres@127.0.0.1:25339/postgres",
);
adminUrl.pathname = new URL(process.env.DIRECT_URL!).pathname;
const superuser = new pg.Pool({ connectionString: adminUrl.toString() });
afterAll(async () => {
  await superuser.end();
  await cleanUp();
});

const mail = () => `nueva-${randomUUID()}@prueba.cr`;
const DAY = 86_400_000;
const sha = (text: string) => createHash("sha256").update(text).digest("hex");
const REFUSED = {
  error: {
    http_code: 403,
    message:
      "Las cuentas se crean solo por invitación: entre con el enlace de su invitación.",
  },
};

// The event as Supabase sends it (user not yet inserted; identities empty).
function event(o: {
  email?: string | null;
  phone?: string;
  provider?: string;
  ip?: string;
}) {
  const provider = o.provider ?? "email";
  const now = new Date().toISOString();
  return {
    metadata: {
      uuid: randomUUID(),
      time: now,
      name: "before-user-created",
      ip_address: o.ip ?? "203.0.113.7",
    },
    user: {
      id: randomUUID(),
      aud: "authenticated",
      role: "",
      email: o.email === undefined ? mail() : (o.email ?? ""),
      phone: o.phone ?? "",
      app_metadata: { provider, providers: [provider] },
      user_metadata: {},
      identities: [],
      created_at: now,
      updated_at: now,
      is_anonymous: false,
    },
  };
}

// As Auth runs it: supabase_auth_admin, which holds nothing else of ours.
async function asAuth(sql: string, params: unknown[] = []) {
  const c = await superuser.connect();
  try {
    await c.query("BEGIN");
    await c.query("SET LOCAL ROLE supabase_auth_admin");
    const rows = (await c.query(sql, params)).rows;
    await c.query("COMMIT");
    return rows;
  } catch (e) {
    await c.query("ROLLBACK");
    return (e as { code?: string }).code ?? String(e);
  } finally {
    c.release();
  }
}
const hook = async (e: ReturnType<typeof event>) => {
  const rows = await asAuth(
    "SELECT app.before_user_created($1::jsonb) AS answer",
    [JSON.stringify(e)],
  );
  return typeof rows === "string" ? rows : rows[0].answer;
};
const allow = (linkHash: string, address: string | null, ip: string | null) =>
  as("app_guest", {}, "SELECT app.allow_signup($1, $2, $3) AS ok", [
    linkHash,
    address,
    ip,
  ]);
const rowsFor = (linkHash: string) =>
  owner
    .query("SELECT * FROM signup_allowances WHERE link_hash = $1", [linkHash])
    .then((r) => r.rows);

describe("app.before_user_created allows", () => {
  it("an open shop invitation's address, however typed", async () => {
    const email = mail();
    await shopInvitation(await admin(), email);
    expect(await hook(event({ email }))).toEqual({});
    expect(await hook(event({ email: `  ${email.toUpperCase()} ` }))).toEqual(
      {},
    );
  });

  it("an open team invitation's address, by code or by Google", async () => {
    const email = mail();
    await teamInvitation(email);
    expect(await hook(event({ email }))).toEqual({});
    expect(await hook(event({ email, provider: "google" }))).toEqual({});
  });

  it("an address the server allowed for an open team link, moments before", async () => {
    const link = await teamInvitation(null);
    const email = mail();
    expect(await allow(link.hash, email, null)).toEqual([{ ok: true }]);
    expect(await hook(event({ email }))).toEqual({});
    expect(await hook(event({ email, provider: "google" }))).toEqual({});
  });

  it("Google's return from the network the server allowed for an open team link", async () => {
    const link = await teamInvitation(null);
    expect(
      await allow(link.hash, null, "2001:db8:abcd:1234:aaaa:bbbb:cccc:dddd"),
    ).toEqual([{ ok: true }]);
    expect(
      await hook(
        event({ provider: "google", ip: "2001:db8:abcd:1234:ffff::9" }),
      ),
    ).toEqual({});
    const v4 = await teamInvitation(null);
    expect(await allow(v4.hash, null, "198.51.100.23")).toEqual([{ ok: true }]);
    expect(
      await hook(event({ provider: "google", ip: "::ffff:198.51.100.23" })),
    ).toEqual({});
  });

  it("Google's return for a bound link's own address, from the allowed network", async () => {
    const email = mail();
    const link = await teamInvitation(email);
    expect(await allow(link.hash, null, "198.51.100.40")).toEqual([
      { ok: true },
    ]);
    expect(
      await hook(event({ email, provider: "google", ip: "198.51.100.40" })),
    ).toEqual({});
  });
});

describe("app.before_user_created refuses", () => {
  it("an unknown address, with Auth's error shape", async () => {
    expect(await hook(event({}))).toEqual(REFUSED);
    expect(await hook(event({ provider: "google" }))).toEqual(REFUSED);
  });

  it("an address whose invitations are no longer open", async () => {
    const lapsed = mail();
    await shopInvitation(await admin(), lapsed, {
      createdAt: new Date(Date.now() - 20 * DAY),
      expiresAt: new Date(Date.now() - DAY),
    });
    expect(await hook(event({ email: lapsed }))).toEqual(REFUSED);
    const revoked = mail();
    await teamInvitation(revoked, { revoked: true });
    expect(await hook(event({ email: revoked }))).toEqual(REFUSED);
  });

  it("an allowance past its ten minutes, or whose link closed since", async () => {
    const link = await teamInvitation(null);
    const email = mail();
    await allow(link.hash, email, null);
    await owner.query(
      "UPDATE signup_allowances SET expires_at = now() - interval '1 second' WHERE link_hash = $1",
      [link.hash],
    );
    expect(await hook(event({ email }))).toEqual(REFUSED);
    const closing = await teamInvitation(null);
    const other = mail();
    await allow(closing.hash, other, null);
    await owner.query(
      "UPDATE invitations SET revoked_at = now(), revoked_by = invited_by WHERE token_hash = $1",
      [closing.hash],
    );
    expect(await hook(event({ email: other }))).toEqual(REFUSED);
  });

  it("another Google account on a bound link, even from the allowed network", async () => {
    const link = await teamInvitation(mail());
    await allow(link.hash, null, "198.51.100.50");
    expect(
      await hook(event({ provider: "google", ip: "198.51.100.50" })),
    ).toEqual(REFUSED);
  });

  it("a code sign-up from the allowed network: the network stands only for Google", async () => {
    const link = await teamInvitation(null);
    await allow(link.hash, null, "198.51.100.60");
    expect(await hook(event({ ip: "198.51.100.60" }))).toEqual(REFUSED);
    expect(
      await hook(event({ provider: "google", ip: "198.51.100.61" })),
    ).toEqual(REFUSED);
  });

  it("an account with no address", async () => {
    expect(await hook(event({ email: null }))).toEqual(REFUSED);
    expect(await hook(event({ email: null, phone: "+50688887777" }))).toEqual(
      REFUSED,
    );
    expect(await hook({} as ReturnType<typeof event>)).toEqual(REFUSED);
  });

  it("never an existing account's address on its own: Auth makes none for it here", async () => {
    const email = mail();
    await account(email, { name: "Marta Ñúñez" });
    expect(await hook(event({ email }))).toEqual(REFUSED);
  });
});

describe("app.allow_signup, as app_guest", () => {
  it("records one row of hashes for an open link, and answers true", async () => {
    const link = await teamInvitation(null);
    const email = mail();
    expect(await allow(link.hash, `  ${email.toUpperCase()}`, null)).toEqual([
      { ok: true },
    ]);
    const rows = await rowsFor(link.hash);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      link_hash: link.hash,
      email_hash: sha(email),
      ip_hash: null,
    });
    expect(Object.keys(rows[0]).sort()).toEqual([
      "created_at",
      "email_hash",
      "expires_at",
      "id",
      "ip_hash",
      "link_hash",
    ]);
    const minutes =
      (rows[0].expires_at.getTime() - rows[0].created_at.getTime()) / 60_000;
    expect(minutes).toBeCloseTo(10, 1);
    for (const value of Object.values(rows[0]))
      expect(String(value)).not.toContain(email.split("@")[0]);
  });

  it("records the network's hash when the address is still Google's to tell", async () => {
    const link = await teamInvitation(null);
    expect(await allow(link.hash, null, "198.51.100.70")).toEqual([
      { ok: true },
    ]);
    expect(await rowsFor(link.hash)).toMatchObject([
      { email_hash: null, ip_hash: sha("198.51.100.70") },
    ]);
    const v6 = await teamInvitation(null);
    await allow(v6.hash, null, "2001:DB8:1:2:3:4:5:6");
    expect(await rowsFor(v6.hash)).toMatchObject([
      { ip_hash: sha("2001:db8:1:2::") },
    ]);
  });

  it("answers false and writes nothing for a closed link, a bound link's other address, or no usable key", async () => {
    const revoked = await teamInvitation(null, { revoked: true });
    expect(await allow(revoked.hash, mail(), null)).toEqual([{ ok: false }]);
    expect(await allow(revoked.hash, null, "198.51.100.80")).toEqual([
      { ok: false },
    ]);
    const bound = await teamInvitation(mail());
    expect(await allow(bound.hash, mail(), null)).toEqual([{ ok: false }]);
    expect(await allow(bound.hash, null, "198.51.100.80")).toEqual([
      { ok: true },
    ]);
    const open = await teamInvitation(null);
    expect(await allow(open.hash, null, "not an address")).toEqual([
      { ok: false },
    ]);
    expect(await allow(open.hash, null, null)).toEqual([{ ok: false }]);
    expect(await allow(open.hash, "   ", null)).toEqual([{ ok: false }]);
    expect(await allow(hash(randomUUID()), mail(), null)).toEqual([
      { ok: false },
    ]);
    expect(await rowsFor(revoked.hash)).toEqual([]);
    expect(await rowsFor(open.hash)).toEqual([]);
    expect(await rowsFor(bound.hash)).toHaveLength(1);
  });

  it("sweeps expired allowances with each new one", async () => {
    const stale = await teamInvitation(null);
    await allow(stale.hash, mail(), null);
    await owner.query(
      "UPDATE signup_allowances SET expires_at = now() - interval '1 minute' WHERE link_hash = $1",
      [stale.hash],
    );
    const fresh = await teamInvitation(null);
    await allow(fresh.hash, mail(), null);
    expect(await rowsFor(stale.hash)).toEqual([]);
  });

  it("reads none, even its own", async () => {
    expect(await as("app_guest", {}, "SELECT 1 FROM signup_allowances")).toBe(
      "42501",
    );
    expect(
      await as(
        "app_guest",
        {},
        "INSERT INTO signup_allowances (link_hash, email_hash) VALUES ($1, $2)",
        [hash(randomUUID()), sha(mail())],
      ),
    ).toBe("42501");
  });
});

describe("who runs what", () => {
  it.each([
    "app_user",
    "app_self",
    "app_pilot",
    "app_form",
    "app_job",
    "app_operator",
    "app_guest",
    "app_onboarding",
    "mechaboard_runtime",
  ])("%s cannot run the hook, nor touch the allowances", async (role) => {
    const sql = "SELECT app.before_user_created($1::jsonb)";
    const e = JSON.stringify(event({}));
    if (role === "app_onboarding") {
      const c = await owner.connect();
      try {
        await c.query("BEGIN");
        await c.query("SET LOCAL ROLE app_onboarding");
        await expect(c.query(sql, [e])).rejects.toMatchObject({
          code: "42501",
        });
      } finally {
        await c.query("ROLLBACK");
        c.release();
      }
      return;
    }
    expect(await as(role, { person: randomUUID() }, sql, [e])).toBe("42501");
    expect(await as(role, {}, "SELECT 1 FROM signup_allowances")).toBe("42501");
  });

  it.each([
    "app_user",
    "app_self",
    "app_pilot",
    "app_form",
    "app_job",
    "app_operator",
    "mechaboard_runtime",
  ])("%s cannot allow a sign-up", async (role) => {
    expect(
      await as(
        role,
        { person: randomUUID() },
        "SELECT app.allow_signup($1, $2, $3)",
        [hash(randomUUID()), mail(), null],
      ),
    ).toBe("42501");
  });

  it("supabase_auth_admin runs the hook alone: no allowance, no table of ours", async () => {
    expect(
      await asAuth("SELECT app.allow_signup($1, $2, $3)", [
        hash(randomUUID()),
        mail(),
        null,
      ]),
    ).toBe("42501");
    expect(await asAuth("SELECT 1 FROM signup_allowances")).toBe("42501");
    expect(await asAuth("SELECT 1 FROM public.invitations")).toBe("42501");
    expect(await asAuth("SELECT app.sign_in_allowed($1)", [mail()])).toBe(
      "42501",
    );
  });
});
