import { randomBytes, randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  CODE_TRIES,
  LINK_CODES_PER_HOUR,
  REMEMBER_DAYS,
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
  sessionAged,
  sessionOn,
  wrongCodes,
} from "./support/link-session";
import { teamShop } from "./support/team";
import { mobile, plateOf } from "../support/unique";
import { delivered } from "../support/delivered";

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
  "status = 'received', accepted_via = 'link', terms_version = '1.1', notice_version = '1.1', terms_text = 'El cliente revisó y está de acuerdo.'";

// A reception received «por enlace» whose customer has this email, with its live link; with none, as an F2-J3 link's may have, it is cleared after.
async function pending(
  t: Team = shop,
  email: string | null = "ana.codigo@example.com",
) {
  const c = await owner.query(
    "INSERT INTO customers (shop_id, kind, name, phone, email) VALUES ($1, 'person', 'Ana Código', $2, $3) RETURNING id",
    [t.shopId, `+506${mobile()}`, email ?? "ana.antes@example.com"],
  );
  const v = await owner.query(
    "INSERT INTO vehicles (shop_id, customer_id, plate, type) VALUES ($1, $2, $3, 'automobile') RETURNING id",
    [t.shopId, c.rows[0].id, plateOf("CO")],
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
    "SELECT app.reception_accept($1, $2, $3, 'Ana Código', $4, '1.1') AS answer",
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

// The superuser alone may write as the owner and then be the guest or the job, in one transaction: one now() for all.
const adminUrl = new URL(
  process.env.TEST_ADMIN_URL ??
    "postgresql://postgres:postgres@127.0.0.1:25339/postgres",
);
adminUrl.pathname = new URL(process.env.DIRECT_URL!).pathname;
const admin = new pg.Pool({ connectionString: adminUrl.toString(), max: 1 });

beforeAll(async () => {
  shop = await teamShop("codigo");
  other = await teamShop("codigo otro");
});
afterAll(async () => {
  await admin.end();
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
        "fresh",
        "locked",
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
      fresh: false,
      locked: false,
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

  // Defaults that the code deployed before F2-J5 calls by.
  it("«Confirmar» as the code before F2-J5 sends it still starts 30 minutes", async () => {
    const p = await pending();
    const { code } = await codeFor(p.token);
    const s = randomBytes(32).toString("base64url");
    expect(
      await as(
        "app_guest",
        {},
        "SELECT app.link_code_check($1, $2, $3, $4) AS answer",
        [hash(p.token), ipHash(), code, hash(s)],
      ),
    ).toEqual([{ answer: "ok" }]);
    await sessionAged(s, "31 minutes");
    expect(await receipt(p.token, s)).toEqual([]);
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
    // The one before, written again, brings no code back (F2-K); it still counts within the minute.
    await emailSet(p.customer, "ana.codigo@example.com");
    expect(await checked(p.token, c.code)).toBe("vencido");
    expect((await codeFor(p.token)).answer).toBe("espera");
  });

  // F2-K: the change ends that customer's alone.
  it("and its session stay through another customer's new address, and through an edit that keeps theirs", async () => {
    const p = await pending();
    const q = await pending();
    const c = await codeFor(p.token);
    const theirs = await sessionOn(q.token);
    await emailSet((await pending()).customer, "otra.persona@example.com");
    await owner.query(
      "UPDATE customers SET name = 'Ana Ñ Otra' WHERE id = $1",
      [q.customer],
    );
    await owner.query(
      "UPDATE customers SET name = 'Ana Ñ Otra' WHERE id = $1",
      [p.customer],
    );
    expect(await receipt(q.token, theirs)).toHaveLength(1);
    expect(await checked(p.token, c.code)).toBe("ok");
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
         app.link_codes_per_day() AS per_day, app.link_wrong_codes() AS wrong,
         extract(epoch FROM app.link_code_fresh())::int / 60 AS fresh,
         (SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'link_codes_expires_at') AS code,
         (SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'link_sessions_expires_at') AS session`,
    );
    expect(r.rows[0].tries).toBe(CODE_TRIES);
    expect(r.rows[0].per_hour).toBe(LINK_CODES_PER_HOUR);
    expect(r.rows[0].code).toContain(
      `'00:${String(CODE_MINUTES).padStart(2, "0")}:00'`,
    );
    expect(r.rows[0]).toMatchObject({
      per_day: 20,
      wrong: 10,
      fresh: SESSION_MINUTES,
    });
    expect(r.rows[0].session).toContain(`'00:${SESSION_MINUTES}:00'`);
    expect(r.rows[0].session).toContain(`'${REMEMBER_DAYS * 24}:00:00'`);
  });
});

describe("a session", () => {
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

  it("lasts 30 minutes, or 7 days on a remembered device, and never longer: less only to end with its link (F2-K2)", async () => {
    const p = await pending();
    const s = await sessionOn(p.token);
    await sessionAged(s, "29 minutes 50 seconds");
    expect(await receipt(p.token, s)).toHaveLength(1);
    await sessionAged(s, "11 seconds");
    expect(await receipt(p.token, s)).toEqual([]);
    const kept = await sessionOn(p.token, { remember: true });
    await sessionAged(kept, "167 hours 59 minutes 50 seconds");
    expect(await receipt(p.token, kept)).toHaveLength(1);
    await sessionAged(kept, "11 seconds");
    expect(await receipt(p.token, kept)).toEqual([]);
    for (const [remembered, length] of [
      [true, "168 hours 1 second"],
      [false, "30 minutes 1 second"],
      [false, "0 seconds"],
    ] as const)
      await expect(
        owner.query(
          `UPDATE link_sessions SET remembered = $2, expires_at = created_at + $3::interval WHERE token_hash = $1`,
          [hash(kept), remembered, length],
        ),
        `${remembered} ${length}`,
      ).rejects.toMatchObject({ constraint: "link_sessions_expires_at" });
  });

  it("a new code on the same browser takes the old session's place, remembered if that one was; another link's session carries nothing", async () => {
    const p = await pending();
    const kept = await sessionOn(p.token, { remember: true });
    await sessionAged(kept, "5 days");
    const again = await sessionOn(p.token, { current: kept });
    expect(await receipt(p.token, kept)).toEqual([]);
    await sessionAged(again, "6 days");
    expect(await receipt(p.token, again)).toHaveLength(1);
    const q = await pending();
    const theirs = await sessionOn(q.token, { current: again });
    expect(await receipt(p.token, again)).toHaveLength(1);
    await sessionAged(theirs, "31 minutes");
    expect(await receipt(q.token, theirs)).toEqual([]);
  });

  it("ends, remembered or not, at once when the link is replaced, the reception voided, the customer erased, their address changed, the link expired, or «Salir»", async () => {
    const ends: Record<
      string,
      (p: Awaited<ReturnType<typeof pending>>, s: string) => Promise<unknown>
    > = {
      replaced: (p) => linkOf(shop, p.id),
      voided: (p) => voided(p.id),
      erased: async (p) => {
        await delivered({ customer: p.customer });
        return as(
          "app_user",
          ctx(shop, "owner"),
          "UPDATE customers SET erased_at = now() WHERE id = $1 RETURNING id",
          [p.customer],
        );
      },
      address: (p) => emailSet(p.customer, "nueva@example.com"),
      "address, then the one before again": async (p) => {
        await emailSet(p.customer, "nueva@example.com");
        await emailSet(p.customer, "ana.codigo@example.com");
      },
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
    for (const [why, end] of Object.entries(ends))
      for (const remember of [false, true]) {
        const p = await pending();
        const s = await sessionOn(p.token, { remember });
        const said = `${why}, ${remember ? "remembered" : "30 minutes"}`;
        expect((await receipt(p.token, s)) as unknown[], said).toHaveLength(1);
        await end(p, s);
        expect(await receipt(p.token, s), said).toEqual([]);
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

// F2-J5: guessing ends at ten; only a new link, «Reenviar enlace», opens again.
describe("the lock", () => {
  const linkRow = (token: string) =>
    owner
      .query(
        "SELECT id, wrong_codes, locked_at FROM reception_links WHERE token_hash = $1",
        [hash(token)],
      )
      .then((r) => r.rows[0]);

  it("ten wrong codes in a row, over several codes, lock the link: no code goes, and the right one opens nothing", async () => {
    const p = await pending();
    const answers = await wrongCodes(p.token, 9);
    expect(answers).not.toContain("bloqueado");
    expect(await gate(p.token)).toMatchObject([{ locked: false }]);
    await codesAged(p.token);
    const { code } = await codeFor(p.token);
    expect(await checked(p.token, "f".repeat(64))).toBe("bloqueado");
    expect(await gate(p.token)).toMatchObject([
      { locked: true, code_until: null },
    ]);
    expect(await checked(p.token, code)).toBe("bloqueado");
    await codesAged(p.token);
    expect((await codeFor(p.token)).answer).toBe("bloqueado");
    expect((await linkRow(p.token)).wrong_codes).toBe(10);
  });

  it("a right code starts the count again", async () => {
    const p = await pending();
    await wrongCodes(p.token, 9);
    await sessionOn(p.token);
    expect((await linkRow(p.token)).wrong_codes).toBe(0);
    expect(await wrongCodes(p.token, 9)).not.toContain("bloqueado");
    expect((await linkRow(p.token)).locked_at).toBeNull();
  });

  it("two wrong codes at once after nine: one lock, counted ten", async () => {
    const p = await pending();
    await wrongCodes(p.token, 9);
    await codesAged(p.token);
    await codeFor(p.token);
    expect(
      await Promise.all([1, 2].map(() => checked(p.token, "f".repeat(64)))),
    ).toEqual(["bloqueado", "bloqueado"]);
    expect((await linkRow(p.token)).wrong_codes).toBe(10);
  });

  it("an open session goes on: whoever guesses throws no customer out", async () => {
    const p = await pending();
    const s = await sessionOn(p.token);
    await wrongCodes(p.token, 10);
    expect(await receipt(p.token, s)).toHaveLength(1);
  });

  it("only a new link opens again: the locked one never does, whoever writes it", async () => {
    const p = await pending();
    await wrongCodes(p.token, 10);
    const { locked_at } = await linkRow(p.token);
    for (const set of ["wrong_codes = 0", "wrong_codes = 3, locked_at = NULL"])
      await owner.query(
        `UPDATE reception_links SET ${set} WHERE token_hash = $1`,
        [hash(p.token)],
      );
    expect(await linkRow(p.token)).toMatchObject({
      wrong_codes: 10,
      locked_at,
    });
    for (const set of ["wrong_codes = 0", "locked_at = NULL"])
      expect(
        await as(
          "app_user",
          ctx(shop, "owner"),
          `UPDATE reception_links SET ${set} WHERE id = $1`,
          [(await linkRow(p.token)).id],
        ),
        set,
      ).toBe("42501");
    const again = await linkOf(shop, p.id);
    expect(await gate(p.token)).toEqual([]);
    expect(await gate(again)).toMatchObject([{ locked: false }]);
    expect(await sessionOn(again)).toBeTruthy();
  });

  it("the roles that see the link see when it was locked; a mechanic and another shop nothing", async () => {
    const p = await pending();
    await wrongCodes(p.token, 10);
    const read = (t: Team, role: Role, column = "locked_at") =>
      as(
        "app_user",
        ctx(t, role),
        `SELECT ${column} FROM reception_links WHERE reception_id = $1`,
        [p.id],
      );
    for (const role of ["owner", "admin", "reception"] as const)
      expect(await read(shop, role), role).toEqual([
        { locked_at: expect.any(Date) },
      ]);
    expect(await read(shop, "mechanic")).toEqual([]);
    expect(await read(other, "owner")).toEqual([]);
    expect(await read(shop, "owner", "wrong_codes")).toBe("42501");
  });
});

// F2-J5: twenty codes a link and Costa Rica's day (UTC-6, no summer time), whatever the hour of the test.
describe("the day's limit", () => {
  const sent = (token: string, times: number, at: string) =>
    owner.query(
      `INSERT INTO link_codes (shop_id, link_id, code_hash, email_hash, created_at, expires_at)
       SELECT l.shop_id, l.id, repeat('a', 64), repeat('b', 64), $3::timestamptz, $3::timestamptz + interval '10 minutes'
       FROM reception_links l, generate_series(1, $2::int) WHERE l.token_hash = $1`,
      [hash(token), times, at],
    );
  const next = (token: string, at: string) =>
    owner
      .query(
        "SELECT app.link_code_next(l.shop_id, l.id, $2::timestamptz) AS n FROM reception_links l WHERE l.token_hash = $1",
        [hash(token), at],
      )
      .then((r) => (r.rows[0].n as Date | null)?.toISOString());

  it("twenty codes of a day hold the next until Costa Rica's midnight, not UTC's", async () => {
    const p = await pending();
    // 00:00 to 10:00 of 22 December in Costa Rica; UTC changes day at 18:00.
    await sent(p.token, 19, "2026-12-22T06:00:00Z");
    expect(await next(p.token, "2026-12-22T20:00:00Z")).not.toBe(
      "2026-12-23T06:00:00.000Z",
    );
    await sent(p.token, 1, "2026-12-22T16:00:00Z");
    for (const at of ["2026-12-22T20:00:00Z", "2026-12-23T05:59:59Z"])
      expect(await next(p.token, at), at).toBe("2026-12-23T06:00:00.000Z");
    // Midnight there: only the minute and the hour are left, long past.
    expect(await next(p.token, "2026-12-23T06:00:00Z")).toBe(
      "2026-12-22T16:01:00.000Z",
    );
  });

  it("yesterday's codes, a second before midnight, count for nothing today", async () => {
    const p = await pending();
    await sent(p.token, 20, "2026-12-22T05:59:59Z");
    expect(await next(p.token, "2026-12-22T08:00:00Z")).toBe(
      "2026-12-22T06:00:59.000Z",
    );
  });

  it("a code the provider refused counts too; the page says when, and none goes", async () => {
    const p = await pending();
    const c = await admin.connect();
    try {
      await c.query("BEGIN");
      await c.query(
        `INSERT INTO link_codes (shop_id, link_id, code_hash, email_hash, created_at, expires_at, failed)
         SELECT l.shop_id, l.id, repeat('a', 64), repeat('b', 64), now(), now() + interval '10 minutes', true
         FROM reception_links l, generate_series(1, 20) WHERE l.token_hash = $1`,
        [hash(p.token)],
      );
      const midnight = await c.query(
        `SELECT greatest(date_trunc('day', now(), 'America/Costa_Rica') + interval '24 hours', now() + interval '1 hour') AS at`,
      );
      await c.query("SET LOCAL ROLE app_guest");
      const g = await c.query("SELECT * FROM app.link_gate($1, $2, $3)", [
        hash(p.token),
        ipHash(),
        hash(""),
      ]);
      expect(g.rows[0].next_code_at).toEqual(midnight.rows[0].at);
      const made = await c.query(
        "SELECT answer FROM app.link_code_new($1, $2, $3)",
        [hash(p.token), ipHash(), codeHash()],
      );
      expect(made.rows[0].answer).toBe("espera");
    } finally {
      await c.query("ROLLBACK");
      c.release();
    }
  });

  it("the daily job keeps the day's codes, which the limit counts, and deletes the days' before", async () => {
    const p = await pending();
    const c = await admin.connect();
    try {
      await c.query("BEGIN");
      await c.query(
        `INSERT INTO link_codes (shop_id, link_id, code_hash, email_hash, created_at, expires_at)
         SELECT l.shop_id, l.id, repeat(k.mark, 64), repeat('b', 64), k.at, k.at + interval '10 minutes'
         FROM reception_links l, (VALUES
           ('a', date_trunc('day', now(), 'America/Costa_Rica')),
           ('c', date_trunc('day', now(), 'America/Costa_Rica') - interval '1 hour 1 second')) AS k(mark, at)
         WHERE l.token_hash = $1`,
        [hash(p.token)],
      );
      await c.query("SET LOCAL ROLE app_job");
      await c.query(
        "SELECT set_config('app.job_kind', 'link_try_retention', true)",
      );
      await c.query("DELETE FROM link_codes");
      await c.query("RESET ROLE");
      const left = await c.query(
        "SELECT left(k.code_hash, 1) AS mark FROM link_codes k JOIN reception_links l ON l.shop_id = k.shop_id AND l.id = k.link_id WHERE l.token_hash = $1",
        [hash(p.token)],
      );
      expect(left.rows).toEqual([{ mark: "a" }]);
    } finally {
      await c.query("ROLLBACK");
      c.release();
    }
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
  });

  // F2-K: the session is asked for once the reception is this «Acepto»'s, not before the wait.
  it("accepts nothing when it waited for the reception while the session ended", async () => {
    const p = await pending();
    const s = await sessionOn(p.token);
    const seen = await seenOf(p.id);
    const first = await owner.connect();
    try {
      await first.query("BEGIN");
      const { rows } = await first.query("SELECT pg_backend_pid() AS pid");
      await first.query("SELECT app.hold_reception($1)", [p.id]);
      await first.query("UPDATE customers SET email = $2 WHERE id = $1", [
        p.customer,
        "ana.cambiada@example.com",
      ]);
      const answer = accept(p.token, s, seen);
      await expect
        .poll(async () => {
          const waiting = await owner.query(
            "SELECT 1 FROM pg_locks WHERE NOT granted AND $1 = ANY (pg_blocking_pids(pid))",
            [rows[0].pid],
          );
          return waiting.rowCount;
        })
        .toBeGreaterThan(0);
      await first.query("COMMIT");
      expect(await answer).toBe("sesion");
    } finally {
      await first.query("ROLLBACK").catch(() => {});
      first.release();
    }
    const { rows } = await owner.query(
      "SELECT accepted_at FROM receptions WHERE id = $1",
      [p.id],
    );
    expect(rows[0].accepted_at).toBeNull();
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

  // F2-J5: a remembered device reads for 7 days; what binds needs the email's owner there now.
  it("needs a code of the last 30 minutes: a remembered session's older one answers 'renovar' and changes nothing; a new code, then it goes", async () => {
    const p = await pending();
    const s = await sessionOn(p.token, { remember: true });
    await sessionAged(s, "29 minutes 50 seconds");
    expect(await gate(p.token, s)).toMatchObject([
      { session: true, fresh: true },
    ]);
    await sessionAged(s, "11 seconds");
    expect(await gate(p.token, s)).toMatchObject([
      { session: true, fresh: false },
    ]);
    expect(await accept(p.token, s, await seenOf(p.id))).toBe("renovar");
    const r = await owner.query(
      "SELECT accepted_at, accepted_by FROM receptions WHERE id = $1",
      [p.id],
    );
    expect(r.rows[0]).toEqual({ accepted_at: null, accepted_by: null });
    const again = await sessionOn(p.token, { current: s });
    expect(await accept(p.token, again, await seenOf(p.id))).toBe("aceptada");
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
    await delivered({ customer: p.customer });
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

  // Every way a remembered session's access ends before its 7 days: by the customer, or by the shop (F2-K2).
  it.each<
    [string, (p: Awaited<ReturnType<typeof pending>>, s: string) => unknown]
  >([
    [
      "«Salir»",
      (p, s) =>
        as("app_guest", {}, "SELECT app.link_session_end($1, $2)", [
          hash(p.token),
          hash(s),
        ]),
    ],
    [
      "the shop revoked its link",
      (p) =>
        as(
          "app_user",
          ctx(shop, "reception"),
          "UPDATE reception_links SET revoked_at = now() WHERE reception_id = $1 RETURNING id",
          [p.id],
        ),
    ],
    ["the shop made a new link", (p) => linkOf(shop, p.id)],
    [
      "the reception was voided",
      (p) =>
        as(
          "app_user",
          { ...ctx(shop, "owner"), settings: { "app.correcting": "on" } },
          "UPDATE receptions SET status = 'voided', void_reason = 'Por error.' WHERE id = $1 RETURNING id",
          [p.id],
        ),
    ],
  ])(
    "the daily job deletes a remembered session once %s, and never a live one",
    async (_, end) => {
      const [ended, live] = [await pending(), await pending()];
      const [gone, stays] = [
        await sessionOn(ended.token, { remember: true }),
        await sessionOn(live.token, { remember: true }),
      ];
      const was = await end(ended, gone);
      // A refusal is its five-character code; a new link answers with its token, which may start with a digit.
      expect(was).not.toEqual(expect.stringMatching(/^[0-9A-Z]{5}$/));
      await deleteOldLinkTries();
      const { rows } = await owner.query<{ token_hash: string }>(
        "SELECT token_hash FROM link_sessions WHERE token_hash = ANY($1)",
        [[hash(gone), hash(stays)]],
      );
      expect(rows.map((r) => r.token_hash)).toEqual([hash(stays)]);
    },
  );

  it("a remembered session never outlives its link (F2-K2)", async () => {
    const p = await pending();
    await owner.query(
      "ALTER TABLE reception_links DISABLE TRIGGER reception_links_guard",
    );
    try {
      await owner.query(
        "UPDATE reception_links SET expires_at = now() + interval '2 days' WHERE reception_id = $1",
        [p.id],
      );
    } finally {
      await owner.query(
        "ALTER TABLE reception_links ENABLE TRIGGER reception_links_guard",
      );
    }
    const { rows: was } = await owner.query<{ expires_at: Date }>(
      "SELECT expires_at FROM reception_links WHERE reception_id = $1",
      [p.id],
    );
    const s = await sessionOn(p.token, { remember: true });
    const { rows } = await owner.query<{ expires_at: Date }>(
      "SELECT expires_at FROM link_sessions WHERE token_hash = $1",
      [hash(s)],
    );
    expect(rows[0].expires_at).toEqual(was[0].expires_at);
  });

  it("the daily job deletes a session past its end, and no code within its hour", async () => {
    const p = await pending();
    const s = await sessionOn(p.token);
    await codeFor(p.token).catch(() => null);
    await owner.query(
      "UPDATE link_sessions SET created_at = now() - interval '31 minutes', expires_at = now() - interval '1 minute' WHERE token_hash = $1",
      [hash(s)],
    );
    await deleteOldLinkTries();
    expect((await codesOf(p.token)).length).toBeGreaterThan(0);
    const sessions = await owner.query(
      "SELECT 1 FROM link_sessions WHERE token_hash = $1",
      [hash(s)],
    );
    expect(sessions.rowCount).toBe(0);
  });
});
