import { createHash, randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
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
import { rollback } from "./support/rollback";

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
// A link's allowance stands for any Google account for ten minutes: each case starts with none.
beforeEach(() => owner.query("DELETE FROM signup_allowances"));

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
}) {
  const provider = o.provider ?? "email";
  const now = new Date().toISOString();
  return {
    metadata: {
      uuid: randomUUID(),
      time: now,
      name: "before-user-created",
      ip_address: "203.0.113.7",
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
    await c.query("ROLLBACK").catch(() => {});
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
const allow = (linkHash: string, address: string | null) =>
  as("app_guest", {}, "SELECT app.allow_signup($1, $2) AS ok", [
    linkHash,
    address,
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
    expect(await allow(link.hash, email)).toEqual([{ ok: true }]);
    expect(await hook(event({ email }))).toEqual({});
    expect(await hook(event({ email, provider: "google" }))).toEqual({});
  });

  it("Google's return for an open team link the server allowed, whatever the account", async () => {
    const link = await teamInvitation(null);
    expect(await allow(link.hash, null)).toEqual([{ ok: true }]);
    expect(await hook(event({ provider: "google" }))).toEqual({});
  });

  it("Google's return with a bound link's own address", async () => {
    const email = mail();
    const link = await teamInvitation(email);
    expect(await allow(link.hash, null)).toEqual([{ ok: true }]);
    expect(await hook(event({ email, provider: "google" }))).toEqual({});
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
    await allow(link.hash, email);
    await owner.query(
      "UPDATE signup_allowances SET expires_at = now() - interval '1 second' WHERE link_hash = $1",
      [link.hash],
    );
    expect(await hook(event({ email }))).toEqual(REFUSED);
    const closing = await teamInvitation(null);
    await allow(closing.hash, null);
    await owner.query(
      "UPDATE invitations SET revoked_at = now(), revoked_by = invited_by WHERE token_hash = $1",
      [closing.hash],
    );
    expect(await hook(event({ provider: "google" }))).toEqual(REFUSED);
  });

  it("an allowance call sweeps at most 100 expired ones, even on the plan that runs the batch's query again for each row", async () => {
    const link = await teamInvitation(null);
    // A new session: one that ran the sweep before keeps its first plan.
    const c = new pg.Client({ connectionString: process.env.DIRECT_URL });
    await c.connect();
    try {
      await c.query("BEGIN");
      await c.query(
        "INSERT INTO signup_allowances (link_hash, email_hash, expires_at) SELECT $1, encode(sha256(convert_to(g::text, 'UTF8')), 'hex'), now() - interval '1 minute' FROM generate_series(1, 300) g",
        [link.hash],
      );
      for (const off of [
        "hashjoin",
        "mergejoin",
        "hashagg",
        "material",
        "sort",
      ])
        await c.query(`SET LOCAL enable_${off} = off`);
      await c.query("SELECT app.allow_signup($1, NULL)", [link.hash]);
      const { rows } = await c.query(
        "SELECT count(*)::int AS n FROM signup_allowances WHERE expires_at <= now()",
      );
      expect(rows[0].n).toBe(200);
    } finally {
      await c.query("ROLLBACK").catch(() => {});
      await c.end();
    }
  });

  it("another Google account on a bound link, even allowed moments before", async () => {
    const link = await teamInvitation(mail());
    await allow(link.hash, null);
    expect(await hook(event({ provider: "google" }))).toEqual(REFUSED);
  });

  it("a code for an address no allowance names: the link alone stands only for Google", async () => {
    const link = await teamInvitation(null);
    await allow(link.hash, null);
    expect(await hook(event({}))).toEqual(REFUSED);
    const named = await teamInvitation(null);
    await allow(named.hash, mail());
    expect(await hook(event({}))).toEqual(REFUSED);
  });

  it("an account with no address", async () => {
    expect(await hook(event({ email: null }))).toEqual(REFUSED);
    expect(await hook(event({ email: null, phone: "+50688887777" }))).toEqual(
      REFUSED,
    );
    expect(await hook({} as ReturnType<typeof event>)).toEqual(REFUSED);
  });

  it("an existing account's address on its own: Auth makes none for it here", async () => {
    const email = mail();
    await account(email, { name: "Marta Ñúñez" });
    expect(await hook(event({ email }))).toEqual(REFUSED);
  });
});

describe("app.allow_signup, as app_guest", () => {
  it("records the address's hash for an open link, and answers true", async () => {
    const link = await teamInvitation(null);
    const email = mail();
    expect(await allow(link.hash, `  ${email.toUpperCase()}`)).toEqual([
      { ok: true },
    ]);
    const rows = await rowsFor(link.hash);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      link_hash: link.hash,
      email_hash: sha(email),
    });
    expect(Object.keys(rows[0]).sort()).toEqual([
      "created_at",
      "email_hash",
      "expires_at",
      "id",
      "link_hash",
    ]);
    const minutes =
      (rows[0].expires_at.getTime() - rows[0].created_at.getTime()) / 60_000;
    expect(minutes).toBeCloseTo(10, 1);
    for (const value of Object.values(rows[0]))
      expect(String(value)).not.toContain(email.split("@")[0]);
  });

  it("records the link alone when the address is still Google's to tell, bound or not", async () => {
    const link = await teamInvitation(null);
    expect(await allow(link.hash, null)).toEqual([{ ok: true }]);
    expect(await rowsFor(link.hash)).toMatchObject([{ email_hash: null }]);
    const bound = await teamInvitation(mail());
    expect(await allow(bound.hash, null)).toEqual([{ ok: true }]);
    expect(await rowsFor(bound.hash)).toHaveLength(1);
  });

  it("keeps one live link-only row per link, its ten minutes starting over with each Google click", async () => {
    const link = await teamInvitation(null);
    await allow(link.hash, null);
    await owner.query(
      "UPDATE signup_allowances SET expires_at = now() + interval '1 minute' WHERE link_hash = $1",
      [link.hash],
    );
    expect(await allow(link.hash, null)).toEqual([{ ok: true }]);
    const rows = await owner.query(
      "SELECT expires_at > now() + interval '9 minutes' AS extended FROM signup_allowances WHERE link_hash = $1",
      [link.hash],
    );
    expect(rows.rows).toEqual([{ extended: true }]);
  });

  it("answers false and writes nothing for a closed link, a bound link's other address, or no address to hash", async () => {
    const revoked = await teamInvitation(null, { revoked: true });
    expect(await allow(revoked.hash, mail())).toEqual([{ ok: false }]);
    expect(await allow(revoked.hash, null)).toEqual([{ ok: false }]);
    const expired = await teamInvitation(null, { expired: true });
    expect(await allow(expired.hash, null)).toEqual([{ ok: false }]);
    const bound = await teamInvitation(mail());
    expect(await allow(bound.hash, mail())).toEqual([{ ok: false }]);
    const open = await teamInvitation(null);
    expect(await allow(open.hash, "   ")).toEqual([{ ok: false }]);
    expect(await allow(hash(randomUUID()), mail())).toEqual([{ ok: false }]);
    expect(await allow(hash(randomUUID()), null)).toEqual([{ ok: false }]);
    for (const l of [revoked, expired, bound, open])
      expect(await rowsFor(l.hash)).toEqual([]);
  });

  it("sweeps expired allowances with each new one", async () => {
    const stale = await teamInvitation(null);
    await allow(stale.hash, mail());
    await owner.query(
      "UPDATE signup_allowances SET expires_at = now() - interval '1 minute' WHERE link_hash = $1",
      [stale.hash],
    );
    const fresh = await teamInvitation(null);
    await allow(fresh.hash, mail());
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
        await rollback(c);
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
        "SELECT app.allow_signup($1, $2)",
        [hash(randomUUID()), mail()],
      ),
    ).toBe("42501");
  });

  it("supabase_auth_admin runs the hook alone: no allowance, no table of ours", async () => {
    expect(
      await asAuth("SELECT app.allow_signup($1, $2)", [
        hash(randomUUID()),
        mail(),
      ]),
    ).toBe("42501");
    expect(await asAuth("SELECT 1 FROM signup_allowances")).toBe("42501");
    expect(await asAuth("SELECT 1 FROM public.invitations")).toBe("42501");
    expect(await asAuth("SELECT app.sign_in_allowed($1)", [mail()])).toBe(
      "42501",
    );
  });
});
