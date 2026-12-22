import { randomBytes, randomInt, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  CODE_TRIES,
  LINK_CODES_PER_HOUR,
  SESSION_MINUTES,
} from "@/server/modules/receptions/link-access";
import { deleteOldLinkTries } from "@/server/modules/receptions/links";
import { CODE_MINUTES } from "@/server/email/link-code";
import type { Role } from "@/shared/permissions";
import { as, hash, owner, runtime } from "./support/contexts";
import {
  checked,
  codeFor,
  codeHash,
  codesAged,
  ipHash,
  sessionOn,
} from "./support/link-session";
import { teamShop } from "./support/team";

// The link's own layer (docs/f2.md, R10, F2-J4): a code by email before the customer's page, then a 30-minute session; the database holds every rule.

type Team = Awaited<ReturnType<typeof teamShop>>;
let shop: Team;
let other: Team;
const ctx = (t: Team, role: Role) => ({
  person: t.ctx[role].profileId,
  shop: t.shopId,
});
const RECEIVED =
  "reported = 'Frenos.', odometer_km = 1000, fuel = 2, damages = '[]', belongings = '[]', photos_none_reason = 'Llovía.', step = 7";
const BY_LINK =
  "status = 'received', accepted_via = 'link', terms_version = '1.1', terms_text = 'El cliente revisó y está de acuerdo.'";

// A reception received «por enlace» whose customer has this email, with its live link; with none, as an F2-J3 link's may have, it is cleared after.
async function pending(
  t: Team = shop,
  email: string | null = "ana.codigo@example.com",
) {
  const c = await owner.query(
    "INSERT INTO customers (shop_id, kind, name, phone, email) VALUES ($1, 'person', 'Ana Código', $2, $3) RETURNING id",
    [
      t.shopId,
      `+5068${String(randomInt(10_000_000)).padStart(7, "0")}`,
      email ?? "ana.antes@example.com",
    ],
  );
  const v = await owner.query(
    "INSERT INTO vehicles (shop_id, customer_id, plate, type) VALUES ($1, $2, $3, 'automobile') RETURNING id",
    [t.shopId, c.rows[0].id, `CO${randomInt(100_000, 999_999)}`],
  );
  const r = await as(
    "app_user",
    ctx(t, "reception"),
    "INSERT INTO receptions (shop_id, vehicle_id) VALUES ($1, $2) RETURNING id",
    [t.shopId, v.rows[0].id],
  );
  if (typeof r === "string") throw new Error(r);
  const id = r[0].id as string;
  for (const set of ["step = 2", RECEIVED, BY_LINK]) {
    const u = await as(
      "app_user",
      ctx(t, "reception"),
      `UPDATE receptions SET ${set} WHERE id = $1 RETURNING id`,
      [id],
    );
    if (typeof u === "string") throw new Error(`${set}: ${u}`);
  }
  const token = await linkOf(t, id);
  if (email === null) await emailSet(c.rows[0].id, null);
  return { id, customer: c.rows[0].id as string, token };
}
async function linkOf(t: Team, receptionId: string) {
  const token = randomBytes(32).toString("base64url");
  const r = await as(
    "app_user",
    ctx(t, "reception"),
    "INSERT INTO reception_links (shop_id, reception_id, token_hash) VALUES ($1, $2, $3) RETURNING id",
    [t.shopId, receptionId, hash(token)],
  );
  if (typeof r === "string") throw new Error(r);
  return token;
}
const gate = (token: string, session = "", ip = ipHash()) =>
  as("app_guest", {}, "SELECT * FROM app.link_gate($1, $2, $3)", [
    hash(token),
    ip,
    hash(session),
  ]);
const receipt = (token: string, session: string) =>
  as("app_guest", {}, "SELECT * FROM app.reception_receipt($1, $2, $3, $4)", [
    hash(token),
    ipHash(),
    hash(randomBytes(32).toString("base64url")),
    hash(session),
  ]);
const accept = (token: string, session: string, seen: string) =>
  as(
    "app_guest",
    {},
    "SELECT app.reception_accept($1, $2, $3, 'Ana Código', $4) AS answer",
    [hash(token), ipHash(), hash(session), seen],
  ).then((r) => (typeof r === "string" ? r : r[0].answer));
const seenOf = (id: string) =>
  owner
    .query(
      "SELECT app.receipt_seen(shop_id, id) AS s FROM receptions WHERE id = $1",
      [id],
    )
    .then((r) => r.rows[0].s as string);
const codesOf = (token: string) =>
  owner
    .query(
      `SELECT k.* FROM link_codes k JOIN reception_links l ON l.shop_id = k.shop_id AND l.id = k.link_id
       WHERE l.token_hash = $1 ORDER BY k.created_at`,
      [hash(token)],
    )
    .then((r) => r.rows);
const triesOf = (ip: string) =>
  owner
    .query("SELECT count(*)::int AS n FROM link_tries WHERE ip_hash = $1", [ip])
    .then((r) => r.rows[0].n as number);
const voided = async (id: string) => {
  const r = await as(
    "app_user",
    { ...ctx(shop, "owner"), settings: { "app.correcting": "on" } },
    "UPDATE receptions SET status = 'voided', void_reason = 'Por error.' WHERE id = $1 RETURNING id",
    [id],
  );
  if (typeof r === "string") throw new Error(r);
};
const emailSet = (customer: string, email: string | null) =>
  owner.query("UPDATE customers SET email = $2 WHERE id = $1", [
    customer,
    email,
  ]);

beforeAll(async () => {
  shop = await teamShop("codigo");
  other = await teamShop("codigo otro");
});
afterAll(async () => {
  await owner.query("DELETE FROM link_tries");
  await shop.cleanUp();
  await other.cleanUp();
});

describe("the page before the code", () => {
  it("shows the shop, its phone and the address masked, nothing of the reception, vehicle or customer; opening it sends nothing", async () => {
    const p = await pending();
    const rows = await gate(p.token);
    if (typeof rows === "string") throw new Error(rows);
    expect(Object.keys(rows[0]).sort()).toEqual(
      [
        "code_until",
        "email_masked",
        "next_code_at",
        "session",
        "shop_name",
        "shop_phone",
        "shop_whatsapp",
      ].sort(),
    );
    expect(rows[0]).toMatchObject({
      email_masked: "a•••@example.com",
      code_until: null,
      next_code_at: null,
      session: false,
    });
    expect(await codesOf(p.token)).toHaveLength(0);
  });

  it("answers a wrong link with nothing, and counts the try", async () => {
    const ip = ipHash();
    expect(await gate(randomBytes(32).toString("base64url"), "", ip)).toEqual(
      [],
    );
    expect(await triesOf(ip)).toBe(1);
  });

  it("says no address for a customer without one: no code can go", async () => {
    const p = await pending(shop, null);
    const rows = await gate(p.token);
    if (typeof rows === "string") throw new Error(rows);
    expect(rows[0].email_masked).toBeNull();
    expect((await codeFor(p.token)).answer).toBe("sin-correo");
    expect(await codesOf(p.token)).toHaveLength(0);
  });
});

describe("a code", () => {
  it("goes to the customer's address now, one a minute and five an hour per link; app_guest writes none itself", async () => {
    const p = await pending();
    const first = await codeFor(p.token);
    expect(first.answer).toBe("enviado");
    expect(first.row.email).toBe("ana.codigo@example.com");
    expect((await codeFor(p.token)).answer).toBe("espera");
    const g = await gate(p.token);
    if (typeof g === "string") throw new Error(g);
    expect(g[0].code_until).not.toBeNull();
    expect((g[0].next_code_at as Date).getTime()).toBeGreaterThan(Date.now());
    // Four more, past each minute: the hour's fifth holds the sixth.
    const link = (await codesOf(p.token))[0].link_id;
    const minutesBack = () =>
      owner.query(
        "UPDATE link_codes SET created_at = created_at - interval '2 minutes', expires_at = expires_at - interval '2 minutes' WHERE link_id = $1",
        [link],
      );
    for (let i = 0; i < LINK_CODES_PER_HOUR - 1; i++) {
      await minutesBack();
      expect((await codeFor(p.token)).answer).toBe("enviado");
    }
    await minutesBack();
    expect((await codeFor(p.token)).answer).toBe("espera");
    await codesAged(p.token);
    expect((await codeFor(p.token)).answer).toBe("enviado");
    expect(
      await as(
        "app_guest",
        {},
        "INSERT INTO link_codes (shop_id, link_id, code_hash, email_hash, expires_at) VALUES ($1, $2, $3, $3, now())",
        [shop.shopId, link, "0".repeat(64)],
      ),
    ).toBe("42501");
  });

  it("works once, the latest alone: an earlier one is wrong, the right one starts a session, then it is used", async () => {
    const p = await pending();
    const old = await codeFor(p.token);
    await codesAged(p.token);
    const latest = await codeFor(p.token);
    expect(await checked(p.token, old.code)).toBe("mal");
    expect(await checked(p.token, latest.code)).toBe("ok");
    expect(await checked(p.token, latest.code)).toBe("vencido");
  });

  it("lasts 10 minutes", async () => {
    const p = await pending();
    const c = await codeFor(p.token);
    await owner.query(
      "UPDATE link_codes SET created_at = now() - interval '10 minutes 1 second', expires_at = now() - interval '1 second' WHERE code_hash = $1",
      [c.code],
    );
    expect(await checked(p.token, c.code)).toBe("vencido");
  });

  it("ends after 5 wrong tries, each counted as a try on the link (MB046); the right one then opens nothing", async () => {
    const p = await pending();
    const c = await codeFor(p.token);
    const ip = ipHash();
    const answers = [];
    for (let i = 0; i < CODE_TRIES; i++)
      answers.push(await checked(p.token, "f".repeat(64), undefined, ip));
    expect(answers).toEqual(["mal", "mal", "mal", "mal", "agotado"]);
    expect(await triesOf(ip)).toBe(CODE_TRIES);
    expect(await checked(p.token, c.code)).toBe("vencido");
  });

  it("ends when the customer's address changes", async () => {
    const p = await pending();
    const c = await codeFor(p.token);
    await emailSet(p.customer, "otra.direccion@example.com");
    expect(await checked(p.token, c.code)).toBe("vencido");
  });

  it("marked failed when the provider refused it: it never works, and still counts within the minute", async () => {
    const p = await pending();
    const c = await codeFor(p.token);
    await as("app_guest", {}, "SELECT app.link_code_failed($1, $2)", [
      hash(p.token),
      c.row.code,
    ]);
    expect(await checked(p.token, c.code)).toBe("vencido");
    expect((await codeFor(p.token)).answer).toBe("espera");
  });

  it("the server's limits are the database's", async () => {
    const r = await owner.query(
      `SELECT app.link_code_tries() AS tries, app.link_codes_per_hour() AS per_hour,
         (SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'link_codes_expires_at') AS code,
         (SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'link_sessions_expires_at') AS session`,
    );
    expect(r.rows[0].tries).toBe(CODE_TRIES);
    expect(r.rows[0].per_hour).toBe(LINK_CODES_PER_HOUR);
    expect(r.rows[0].code).toContain(
      `'00:${String(CODE_MINUTES).padStart(2, "0")}:00'`,
    );
    expect(r.rows[0].session).toContain(`'00:${SESSION_MINUTES}:00'`);
  });
});

describe("a session", () => {
  it("opens the receipt on its link alone, never another's", async () => {
    const p = await pending();
    const q = await pending();
    const s = await sessionOn(p.token);
    const mine = await receipt(p.token, s);
    expect(typeof mine !== "string" && mine.length).toBe(1);
    expect(await receipt(q.token, s)).toEqual([]);
    expect(
      await receipt(p.token, randomBytes(32).toString("base64url")),
    ).toEqual([]);
    const g = await gate(p.token, s);
    expect(typeof g !== "string" && g[0].session).toBe(true);
  });

  it("lasts 30 minutes", async () => {
    const p = await pending();
    const s = await sessionOn(p.token);
    await owner.query(
      "UPDATE link_sessions SET created_at = now() - interval '30 minutes 1 second', expires_at = now() - interval '1 second' WHERE token_hash = $1",
      [hash(s)],
    );
    expect(await receipt(p.token, s)).toEqual([]);
  });

  it("ends at once when the link is replaced, the reception voided, the customer erased, their address changed, the link expired, or «Salir»", async () => {
    const ends: Record<
      string,
      (p: Awaited<ReturnType<typeof pending>>, s: string) => Promise<unknown>
    > = {
      replaced: (p) => linkOf(shop, p.id),
      voided: (p) => voided(p.id),
      erased: (p) =>
        as(
          "app_user",
          ctx(shop, "owner"),
          "UPDATE customers SET erased_at = now() WHERE id = $1 RETURNING id",
          [p.customer],
        ),
      address: (p) => emailSet(p.customer, "nueva@example.com"),
      // Its 30 days past: its guard dates every link, so the owner moves it with the guard off.
      expired: async (p) => {
        const c = await owner.connect();
        try {
          await c.query("BEGIN");
          await c.query(
            "ALTER TABLE reception_links DISABLE TRIGGER reception_links_guard",
          );
          await c.query(
            "UPDATE reception_links SET expires_at = now() - interval '1 second' WHERE token_hash = $1",
            [hash(p.token)],
          );
          await c.query(
            "ALTER TABLE reception_links ENABLE TRIGGER reception_links_guard",
          );
          await c.query("COMMIT");
        } catch (e) {
          await c.query("ROLLBACK");
          throw e;
        } finally {
          c.release();
        }
      },
      salir: (p, s) =>
        as("app_guest", {}, "SELECT app.link_session_end($1, $2)", [
          hash(p.token),
          hash(s),
        ]),
    };
    for (const [why, end] of Object.entries(ends)) {
      const p = await pending();
      const s = await sessionOn(p.token);
      expect((await receipt(p.token, s)) as unknown[], why).toHaveLength(1);
      await end(p, s);
      expect(await receipt(p.token, s), why).toEqual([]);
    }
  });

  it("a voided reception's page opens again after a new code, said voided", async () => {
    const p = await pending();
    await sessionOn(p.token);
    await voided(p.id);
    const s = await sessionOn(p.token);
    const r = await receipt(p.token, s);
    expect(typeof r !== "string" && r[0].status).toBe("voided");
  });
});

describe("two at once, as a double tap or two tabs send them", () => {
  it("«Enviarme el código» while another send is under way waits for it, and meets its minute: one code", async () => {
    const p = await pending();
    const first = await runtime.connect();
    try {
      await first.query("BEGIN");
      await first.query("SET LOCAL ROLE app_guest");
      const made = await first.query(
        "SELECT answer FROM app.link_code_new($1, $2, $3)",
        [hash(p.token), ipHash(), codeHash()],
      );
      expect(made.rows[0].answer).toBe("enviado");
      const second = codeFor(p.token);
      // The second waits on the link's lock until the first commits.
      await expect
        .poll(
          async () =>
            (
              await owner.query(
                "SELECT count(*)::int AS n FROM pg_locks WHERE NOT granted AND locktype = 'advisory'",
              )
            ).rows[0].n,
          { timeout: 10_000 },
        )
        .toBeGreaterThan(0);
      await first.query("COMMIT");
      expect((await second).answer).toBe("espera");
    } finally {
      await first.query("ROLLBACK");
      first.release();
    }
    expect(await codesOf(p.token)).toHaveLength(1);
  });

  it("the right code confirmed three times at the same moment starts one session: it works once", async () => {
    const p = await pending();
    const { code } = await codeFor(p.token);
    const answers = await Promise.all(
      [1, 2, 3].map(() => checked(p.token, code)),
    );
    expect(answers.filter((a) => a === "ok")).toHaveLength(1);
    const { rows } = await owner.query(
      `SELECT count(*)::int AS n FROM link_sessions k JOIN reception_links l ON l.shop_id = k.shop_id AND l.id = k.link_id
       WHERE l.token_hash = $1`,
      [hash(p.token)],
    );
    expect(rows[0].n).toBe(1);
  });
});

describe("«Acepto» within a session", () => {
  it("the link alone opens nothing: F2-J3's receipt, photo and «Acepto» without a session are gone (F2-J4's contract)", async () => {
    const p = await pending();
    const key = hash(randomBytes(8).toString("hex"));
    for (const [sql, params] of [
      [
        "SELECT * FROM app.reception_receipt($1, $2, $3)",
        [hash(p.token), ipHash(), key],
      ],
      [
        "SELECT app.reception_receipt_photo($1, $2, $3::uuid, $4)",
        [hash(p.token), ipHash(), randomUUID(), key],
      ],
      [
        "SELECT app.reception_accept($1, $2, 'Ana Código', $3)",
        [hash(p.token), ipHash(), await seenOf(p.id)],
      ],
    ] as const)
      expect(await as("app_guest", {}, sql, [...params]), sql).toBe("42883");
  });

  it("without one, or after it ended, answers 'sesion' and changes nothing", async () => {
    const p = await pending();
    expect(
      await accept(
        p.token,
        randomBytes(32).toString("base64url"),
        await seenOf(p.id),
      ),
    ).toBe("sesion");
    const s = await sessionOn(p.token);
    await as("app_guest", {}, "SELECT app.link_session_end($1, $2)", [
      hash(p.token),
      hash(s),
    ]);
    expect(await accept(p.token, s, await seenOf(p.id))).toBe("sesion");
    const r = await owner.query(
      "SELECT accepted_at, accepted_by, accepted_email FROM receptions WHERE id = $1",
      [p.id],
    );
    expect(r.rows[0]).toEqual({
      accepted_at: null,
      accepted_by: null,
      accepted_email: null,
    });
  });

  it("stores the address the code went to with the typed name; the roles that see contacts read it, a mechanic and the receptions' columns never", async () => {
    const p = await pending();
    const s = await sessionOn(p.token);
    expect(await accept(p.token, s, await seenOf(p.id))).toBe("aceptada");
    const r = await owner.query(
      "SELECT accepted_by, accepted_email FROM receptions WHERE id = $1",
      [p.id],
    );
    expect(r.rows[0]).toEqual({
      accepted_by: "Ana Código",
      accepted_email: "ana.codigo@example.com",
    });
    for (const role of ["owner", "admin", "reception"] as const) {
      const c = await as(
        "app_user",
        ctx(shop, role),
        "SELECT accepted_email FROM app.reception_contacts(ARRAY[$1]::uuid[])",
        [p.id],
      );
      expect(c, role).toEqual([{ accepted_email: "ana.codigo@example.com" }]);
    }
    expect(
      await as(
        "app_user",
        ctx(shop, "mechanic"),
        "SELECT accepted_email FROM app.reception_contacts(ARRAY[$1]::uuid[])",
        [p.id],
      ),
    ).toBe("MB030");
    expect(
      await as(
        "app_user",
        ctx(shop, "owner"),
        "SELECT accepted_email FROM receptions WHERE id = $1",
        [p.id],
      ),
    ).toBe("42501");
    expect(
      await as(
        "app_user",
        ctx(shop, "owner"),
        "UPDATE receptions SET accepted_email = 'x@example.com' WHERE id = $1",
        [p.id],
      ),
    ).toBe("42501");
  });

  it("an erasure moves the address to the evidence for the owner and the admin (R16), and deletes the link's codes and sessions", async () => {
    const p = await pending();
    const s = await sessionOn(p.token);
    expect(await accept(p.token, s, await seenOf(p.id))).toBe("aceptada");
    await codeFor(p.token).catch(() => null);
    const e = await as(
      "app_user",
      ctx(shop, "owner"),
      "UPDATE customers SET erased_at = now() WHERE id = $1 RETURNING id",
      [p.customer],
    );
    if (typeof e === "string") throw new Error(e);
    const r = await owner.query(
      `SELECT r.accepted_email, v.accepted_email AS kept,
         (SELECT count(*)::int FROM link_codes k JOIN reception_links l ON l.shop_id = k.shop_id AND l.id = k.link_id WHERE l.reception_id = r.id) AS codes,
         (SELECT count(*)::int FROM link_sessions k JOIN reception_links l ON l.shop_id = k.shop_id AND l.id = k.link_id WHERE l.reception_id = r.id) AS sessions
       FROM receptions r JOIN reception_evidence v ON v.shop_id = r.shop_id AND v.reception_id = r.id WHERE r.id = $1`,
      [p.id],
    );
    expect(r.rows[0]).toEqual({
      accepted_email: null,
      kept: "ana.codigo@example.com",
      codes: 0,
      sessions: 0,
    });
    expect(
      await as(
        "app_user",
        ctx(shop, "admin"),
        "SELECT accepted_email FROM reception_evidence WHERE reception_id = $1",
        [p.id],
      ),
    ).toEqual([{ accepted_email: "ana.codigo@example.com" }]);
    expect(
      await as(
        "app_user",
        ctx(shop, "reception"),
        "SELECT accepted_email FROM reception_evidence WHERE reception_id = $1",
        [p.id],
      ),
    ).toEqual([]);
  });
});

describe("codes and sessions, for the shop", () => {
  it("who receives reads when they went and began, never a hash; a mechanic and another shop nothing", async () => {
    const p = await pending();
    await sessionOn(p.token);
    expect(
      (
        (await as(
          "app_user",
          ctx(shop, "reception"),
          "SELECT created_at, used_at FROM link_codes",
          [],
        )) as unknown[]
      ).length,
    ).toBeGreaterThan(0);
    expect(
      (
        (await as(
          "app_user",
          ctx(shop, "reception"),
          "SELECT created_at FROM link_sessions",
          [],
        )) as unknown[]
      ).length,
    ).toBeGreaterThan(0);
    expect(
      await as(
        "app_user",
        ctx(shop, "owner"),
        "SELECT code_hash FROM link_codes",
        [],
      ),
    ).toBe("42501");
    expect(
      await as(
        "app_user",
        ctx(shop, "owner"),
        "SELECT token_hash FROM link_sessions",
        [],
      ),
    ).toBe("42501");
    expect(
      await as(
        "app_user",
        ctx(shop, "mechanic"),
        "SELECT id FROM link_codes",
        [],
      ),
    ).toEqual([]);
    expect(
      await as(
        "app_user",
        ctx(other, "owner"),
        "SELECT id FROM link_sessions",
        [],
      ),
    ).toEqual([]);
  });

  it("the daily job deletes codes past their hour and sessions past their 30 minutes, nothing younger", async () => {
    const p = await pending();
    const s = await sessionOn(p.token);
    await codeFor(p.token).catch(() => null);
    await owner.query(
      "UPDATE link_sessions SET created_at = now() - interval '31 minutes', expires_at = now() - interval '1 minute' WHERE token_hash = $1",
      [hash(s)],
    );
    await deleteOldLinkTries();
    const left = await codesOf(p.token);
    expect(
      left.every((k) => k.created_at > new Date(Date.now() - 3_600_000)),
    ).toBe(true);
    expect(left.length).toBeGreaterThan(0);
    const sessions = await owner.query(
      "SELECT 1 FROM link_sessions WHERE token_hash = $1",
      [hash(s)],
    );
    expect(sessions.rowCount).toBe(0);
  });
});
