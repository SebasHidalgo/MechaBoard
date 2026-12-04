import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, describe, expect, it } from "vitest";
import { withShop, type ShopContext } from "@/server/db";
import {
  acceptInvitation,
  hashToken,
  invitationByToken,
} from "@/server/modules/invitations/accept";
import { ensureProfile } from "@/server/modules/people/profile";
import { shopWithOwner } from "../support/shops";
import {
  INVITATION_EMAILS_PER_HOUR,
  INVITATION_EMAIL_WINDOW_MS,
  InviteEmailError,
  deliverInvitationEmail,
  inviteMember,
  listTeam,
  resendInvitation,
} from "@/server/modules/shops/members";

const owner = new pg.Pool({ connectionString: process.env.DIRECT_URL });
const shops: string[] = [];
const profiles: string[] = [];
afterAll(async () => {
  await owner.query("DELETE FROM shops WHERE id = ANY($1)", [shops]);
  await owner.query("DELETE FROM profiles WHERE id = ANY($1)", [profiles]);
  await owner.end();
});

async function person(name: string, email?: string) {
  const id = randomUUID();
  profiles.push(id);
  await ensureProfile(id, name, null, email ?? null);
  return id;
}

// The link's offer as a signed-in person sees it: any person, since the link is what grants it.
let viewer: string | undefined;
const offerOf = async (token: string) =>
  invitationByToken((viewer ??= await person("Ñ ve el enlace")), token);

async function shop() {
  const ownerId = await person("Ñ dueña reglas");
  const s = await shopWithOwner(ownerId, {
    name: "Taller Ñ Reglas",
    canton: "103",
    phone: "2222-3333",
  });
  shops.push(s.id);
  const asOwner: ShopContext = {
    profileId: ownerId,
    shopId: s.id,
    role: "owner",
  };
  return { id: s.id, ownerId, asOwner };
}

async function member(shopId: string, role: "admin" | "mechanic") {
  const id = await person(`Ñ ${role} reglas`);
  await owner.query(
    "INSERT INTO memberships (shop_id, profile_id, role) VALUES ($1, $2, $3)",
    [shopId, id, role],
  );
  return { profileId: id, shopId, role } as ShopContext;
}

// A refusal's SQLSTATE: on the app's mapped error, or on the database's own (a missing privilege).
type DriverError = {
  meta?: { driverAdapterError?: { cause?: { originalCode?: string } } };
};
const sqlState = (e: DriverError & { cause?: DriverError }) =>
  (e.cause ?? e).meta?.driverAdapterError?.cause?.originalCode;

const address = (tag: string) => `${tag}+${randomUUID()}@example.com`;

// A row written straight to the table, as any caller could: the database must refuse it alone.
async function insertInvitation(
  shopId: string,
  invitedBy: string,
  fields: Record<string, unknown> = {},
) {
  const row: Record<string, unknown> = {
    shop_id: shopId,
    role: "mechanic",
    token_hash: hashToken(randomUUID()),
    invited_by: invitedBy,
    expires_at: new Date(Date.now() + 7 * 86_400_000),
    ...fields,
  };
  const keys = Object.keys(row);
  return owner.query(
    `INSERT INTO invitations (${keys.join(", ")}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(", ")}) RETURNING id`,
    Object.values(row),
  );
}

const refusal = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: { code?: string; constraint?: string }) => ({
      code: e.code,
      constraint: e.constraint,
    }),
  );

describe("the invitations table holds its own rules", () => {
  it.each([
    [
      "an address not stored lower-case",
      { email: "Ana@Example.com" },
      "invitations_email_normalized",
    ],
    [
      "an address with spaces around it",
      { email: " ana@example.com " },
      "invitations_email_normalized",
    ],
    [
      "something that is not an address",
      { email: "ana.example.com" },
      "invitations_email_shape",
    ],
    [
      "an address past 254 characters",
      { email: `${"a".repeat(243)}@example.com` },
      "invitations_email_shape",
    ],
    [
      "an expiry not after its creation",
      { created_at: new Date(), expires_at: new Date(Date.now() - 1000) },
      "invitations_expires_after_created",
    ],
    [
      "accepted with no one who accepted",
      { accepted_at: new Date() },
      "invitations_accepted_pair",
    ],
    [
      "revoked with no one who revoked",
      { revoked_at: new Date() },
      "invitations_revoked_pair",
    ],
  ])("refuses %s", async (_, fields, constraint) => {
    const s = await shop();
    expect(await refusal(insertInvitation(s.id, s.ownerId, fields))).toEqual({
      code: "23514",
      constraint,
    });
  });

  it("refuses an invitation both accepted and revoked", async () => {
    const s = await shop();
    const now = new Date();
    expect(
      await refusal(
        insertInvitation(s.id, s.ownerId, {
          accepted_at: now,
          accepted_by: s.ownerId,
          revoked_at: now,
          revoked_by: s.ownerId,
        }),
      ),
    ).toEqual({ code: "23514", constraint: "invitations_accepted_or_revoked" });
  });

  it("knows only the four roles", async () => {
    const s = await shop();
    expect(
      await refusal(insertInvitation(s.id, s.ownerId, { role: "jefe" })),
    ).toMatchObject({ code: "22P02" });
  });

  it("never stores one token hash twice", async () => {
    const s = await shop();
    const token_hash = hashToken(randomUUID());
    await insertInvitation(s.id, s.ownerId, { token_hash });
    expect(
      await refusal(insertInvitation(s.id, s.ownerId, { token_hash })),
    ).toEqual({ code: "23505", constraint: "invitations_token_hash_key" });
  });
});

// An invitation's dates are the database's: when it was made, and its expiry 7 days later.
describe("an invitation's dates", () => {
  it("are the database's, whatever a member's write says", async () => {
    const s = await shop();
    const link = hashToken(randomUUID());
    await withShop(
      s.asOwner,
      (db) =>
        db.$executeRaw`INSERT INTO invitations (shop_id, role, token_hash, invited_by, created_at)
        VALUES (${s.id}::uuid, 'mechanic', ${link}, ${s.ownerId}::uuid, '2000-01-01')`,
    );
    const r = await owner.query(
      `SELECT created_at > now() - interval '1 minute' AS fresh,
              expires_at - created_at = interval '7 days' AS week
       FROM invitations WHERE token_hash = $1`,
      [link],
    );
    expect(r.rows).toEqual([{ fresh: true, week: true }]);
  });

  it("a revocation's time is the database's too, whatever a member's write says", async () => {
    const s = await shop();
    const made = await inviteMember(s.asOwner, "mechanic", address("revoca"));
    await withShop(
      s.asOwner,
      (db) =>
        db.$executeRaw`UPDATE invitations SET revoked_at = '2000-01-01', revoked_by = ${s.ownerId}::uuid
        WHERE id = ${made.id}::uuid`,
    );
    const r = await owner.query(
      "SELECT revoked_at > now() - interval '1 minute' AS fresh FROM invitations WHERE id = $1",
      [made.id],
    );
    expect(r.rows[0].fresh).toBe(true);
  });

  it("expire exactly 7 days after the invitation was made, by the database's clock", async () => {
    const s = await shop();
    const made = await inviteMember(s.asOwner, "mechanic", address("fechas"));
    const r = await owner.query(
      `SELECT expires_at - created_at = interval '7 days' AS week
       FROM invitations WHERE id = $1`,
      [made.id],
    );
    expect(r.rows[0].week).toBe(true);
  });
});

describe("one open invitation per address and shop", () => {
  it("refuses a second open one for the same address", async () => {
    const s = await shop();
    const email = address("doble");
    await insertInvitation(s.id, s.ownerId, { email });
    expect(await refusal(insertInvitation(s.id, s.ownerId, { email }))).toEqual(
      { code: "23505", constraint: "invitations_open_email_key" },
    );
  });

  it("allows it once the first is accepted or revoked, in another shop, or by link", async () => {
    const a = await shop();
    const b = await shop();
    const email = address("libre");
    const first = (await insertInvitation(a.id, a.ownerId, { email })).rows[0]
      .id;
    await owner.query(
      "UPDATE invitations SET revoked_at = now(), revoked_by = $2 WHERE id = $1",
      [first, a.ownerId],
    );
    await insertInvitation(a.id, a.ownerId, { email });
    await insertInvitation(b.id, b.ownerId, { email });
    await insertInvitation(a.id, a.ownerId);
    await insertInvitation(a.id, a.ownerId);
  });

  it("an expired one gives way to a new one, and its link still says it expired", async () => {
    const s = await shop();
    const email = address("vencida");
    const old = randomUUID();
    await insertInvitation(s.id, s.ownerId, {
      email,
      token_hash: hashToken(old),
      created_at: new Date(Date.now() - 8 * 86_400_000),
      expires_at: new Date(Date.now() - 86_400_000),
    });
    const fresh = await inviteMember(s.asOwner, "mechanic", email);
    expect(fresh.email).toBe(email);
    await expect(offerOf(old)).rejects.toMatchObject({
      reason: "expired",
    });
    const rows = await owner.query(
      "SELECT superseded_at IS NOT NULL AS superseded FROM invitations WHERE shop_id = $1 AND email = $2 ORDER BY created_at",
      [s.id, email],
    );
    expect(rows.rows).toEqual([{ superseded: true }, { superseded: false }]);
  });

  it("refuses an invitation born superseded, which the index would not count", async () => {
    const s = await shop();
    const email = address("nace");
    await insertInvitation(s.id, s.ownerId, { email });
    expect(
      await refusal(
        insertInvitation(s.id, s.ownerId, { email, superseded_at: new Date() }),
      ),
    ).toMatchObject({ code: "MB007" });
  });

  it("only the database supersedes: a member never marks one by hand", async () => {
    const s = await shop();
    const expired = (
      await insertInvitation(s.id, s.ownerId, {
        email: address("mano"),
        created_at: new Date(Date.now() - 8 * 86_400_000),
        expires_at: new Date(Date.now() - 86_400_000),
      })
    ).rows[0].id;
    for (const ctx of [s.asOwner, await member(s.id, "mechanic")]) {
      const code = await withShop(
        ctx,
        (db) =>
          db.$executeRaw`UPDATE invitations SET superseded_at = now() WHERE id = ${expired}::uuid`,
      ).then(() => null, sqlState);
      // app_user holds no UPDATE on superseded_at: refused before any trigger runs.
      expect(code).toBe("42501");
    }
    // Nor on the link: not even inside a token change.
    const code = await withShop(
      s.asOwner,
      (db) =>
        db.$executeRaw`UPDATE invitations SET superseded_at = now(), token_hash = ${hashToken(randomUUID())} WHERE id = ${expired}::uuid`,
    ).then(() => null, sqlState);
    expect(code).toBe("42501");
  });

  it("through the app, the second is told the address already has one", async () => {
    const s = await shop();
    const email = address("app");
    const write = () =>
      withShop(s.asOwner, (db) =>
        db.invitation.create({
          data: {
            shopId: s.id,
            role: "mechanic",
            email,
            tokenHash: hashToken(randomUUID()),
            invitedBy: s.ownerId,
          },
        }),
      );
    await write();
    await expect(write()).rejects.toMatchObject({
      name: "InviteEmailError",
      reason: "pending",
    });
  });
});

describe("an invitation email belongs to an invitation of its own shop", () => {
  it("refuses a row naming another shop's invitation, whoever writes it", async () => {
    const a = await shop();
    const b = await shop();
    const theirs = await inviteMember(b.asOwner, "mechanic", address("ajena"));
    expect(
      await refusal(
        owner.query(
          "INSERT INTO invitation_emails (shop_id, invitation_id) VALUES ($1, $2)",
          [a.id, theirs.id],
        ),
      ),
    ).toEqual({
      code: "23503",
      constraint: "invitation_emails_shop_id_invitation_id_fkey",
    });
  });

  // A sent email's link becomes the invitation's, so only who may invite for that role writes one.
  const writeEmail = (ctx: ShopContext, invitationId: string) =>
    refusal(
      withShop(
        ctx,
        (db) =>
          db.$executeRaw`INSERT INTO invitation_emails (shop_id, invitation_id, token_hash)
          VALUES (${ctx.shopId}::uuid, ${invitationId}::uuid, ${hashToken(randomUUID())})`,
      ).catch((e) => {
        throw { code: sqlState(e) };
      }),
    );

  // A mechanic is stopped by the policy (invitation_emails_managers); an admin, by the guard.
  it.each([
    [
      "a mechanic, for a mechanic's invitation",
      "mechanic",
      "mechanic",
      "42501",
    ],
    ["an admin, for an admin's invitation", "admin", "admin", "MB003"],
  ] as const)(
    "refuses a row from %s: no link of their own",
    async (_, actor, invited, code) => {
      const s = await shop();
      const sent = await inviteMember(s.asOwner, invited, address("suyo"));
      await deliverInvitationEmail(s.asOwner, sent.emailId!, async () => {});
      expect(await writeEmail(await member(s.id, actor), sent.id)).toEqual({
        code,
        constraint: undefined,
      });
      expect((await offerOf(sent.token)).email).toBe(sent.email);
    },
  );

  it("refuses a row for a link invitation or a closed one, even from the owner", async () => {
    const s = await shop();
    const link = await inviteMember(s.asOwner, "mechanic");
    expect(await writeEmail(s.asOwner, link.id)).toMatchObject({
      code: "MB003",
    });
    const closed = await inviteMember(
      s.asOwner,
      "mechanic",
      address("cerrada"),
    );
    await owner.query(
      "UPDATE invitations SET revoked_at = now(), revoked_by = $2 WHERE id = $1",
      [closed.id, s.ownerId],
    );
    expect(await writeEmail(s.asOwner, closed.id)).toMatchObject({
      code: "MB003",
    });
  });

  // The server never resends an expired invitation (a superseded one is always expired); nor may a write straight to the table.
  it("refuses a row for an expired invitation, even from the owner", async () => {
    const s = await shop();
    const day = 86_400_000;
    const expired = (
      await insertInvitation(s.id, s.ownerId, {
        email: address("vencida"),
        created_at: new Date(Date.now() - 8 * day),
        expires_at: new Date(Date.now() - day),
      })
    ).rows[0].id;
    expect(await writeEmail(s.asOwner, expired)).toMatchObject({
      code: "MB008",
    });
  });

  // The server counts before it writes; the database counts a member's own write too.
  it("refuses the email past the hourly limit, written straight to the table", async () => {
    const s = await shop();
    const sent = await inviteMember(s.asOwner, "mechanic", address("tope"));
    for (let n = 1; n < INVITATION_EMAILS_PER_HOUR; n++)
      expect(await writeEmail(s.asOwner, sent.id)).toBeNull();
    expect(await writeEmail(s.asOwner, sent.id)).toMatchObject({
      code: "MB013",
    });
    const { rows } = await owner.query(
      "SELECT app.invitation_emails_per_hour() AS n",
    );
    expect(rows[0].n).toBe(INVITATION_EMAILS_PER_HOUR);
  });

  // The hour is the server's (INVITATION_EMAIL_WINDOW_MS): an email just inside it counts, one just outside does not.
  it("counts the same window as the server", async () => {
    const minute = 60_000;
    const cases = [
      [INVITATION_EMAIL_WINDOW_MS - minute, { code: "MB013" }],
      [INVITATION_EMAIL_WINDOW_MS + minute, null],
    ] as const;
    for (const [ago, answer] of cases) {
      const s = await shop();
      const sent = await inviteMember(s.asOwner, "mechanic", address("hora"));
      for (let n = 1; n < INVITATION_EMAILS_PER_HOUR; n++) {
        const { rows } = await owner.query(
          `INSERT INTO invitation_emails (shop_id, invitation_id, token_hash, sent_at)
           VALUES ($1, $2, $3, now() - make_interval(secs => $4)) RETURNING id`,
          [s.id, sent.id, hashToken(randomUUID()), ago / 1000],
        );
        await owner.query(
          "UPDATE invitation_emails SET status = 'sent' WHERE id = $1",
          [rows[0].id],
        );
      }
      expect(await writeEmail(s.asOwner, sent.id)).toEqual(answer);
    }
  });

  // The newest email sent wins the link, so its time is the database's, never the writer's.
  it("an email's time is the database's: a member never dates one", async () => {
    const s = await shop();
    const sent = await inviteMember(s.asOwner, "mechanic", address("fecha"));
    // Naming a time is refused: app_user holds no INSERT on sent_at.
    const code = await withShop(
      s.asOwner,
      (db) =>
        db.$executeRaw`INSERT INTO invitation_emails (shop_id, invitation_id, token_hash, sent_at)
        VALUES (${s.id}::uuid, ${sent.id}::uuid, ${hashToken(randomUUID())}, now() + interval '1 day')`,
    ).then(() => null, sqlState);
    expect(code).toBe("42501");
    // The row the app writes takes the database's clock, the moment it is written.
    const r = await owner.query(
      "SELECT sent_at <= now() AND sent_at > now() - interval '1 minute' AS stamped FROM invitation_emails WHERE id = $1",
      [sent.emailId],
    );
    expect(r.rows[0].stamped).toBe(true);
  });
});

// An email row written by hand with its time: a process that died between the commit and the send.
const pendingSince = (
  shopId: string,
  invitationId: string,
  minutesAgo: number,
) =>
  owner.query(
    `INSERT INTO invitation_emails (shop_id, invitation_id, token_hash, sent_at)
     VALUES ($1, $2, $3, now() - make_interval(mins => $4))`,
    [shopId, invitationId, hashToken(randomUUID()), minutesAgo],
  );

// Only the sender (whatever their role now) or the owner connection records its answer.
describe("an email's sender", () => {
  const mark = (
    ctx: ShopContext,
    emailId: string,
    status: "pending" | "sent" | "failed",
  ) =>
    withShop(ctx, async (db) => {
      const r = await db.$queryRaw<{ done: boolean }[]>`
        SELECT app.record_invitation_email(${emailId}::uuid, ${status}::invitation_email_status) AS done`;
      return r[0].done;
    }).then(
      (done) => done,
      (e) => sqlState(e),
    );

  it("records it once, and only as sent or failed", async () => {
    const s = await shop();
    const sent = await inviteMember(s.asOwner, "mechanic", address("una"));
    expect(await mark(s.asOwner, sent.emailId!, "pending")).toBe("MB010");
    expect(await mark(s.asOwner, sent.emailId!, "sent")).toBe(true);
    expect(await mark(s.asOwner, sent.emailId!, "failed")).toBe(false);
    expect(await mark(s.asOwner, randomUUID(), "sent")).toBe(false);
  });

  it("records it from a role that no longer reads email rows", async () => {
    const s = await shop();
    const admin = await member(s.id, "admin");
    const sent = await inviteMember(admin, "mechanic", address("bajado"));
    await owner.query(
      "UPDATE memberships SET role = 'reception' WHERE shop_id = $1 AND profile_id = $2",
      [s.id, admin.profileId],
    );
    expect(
      await mark({ ...admin, role: "reception" }, sent.emailId!, "sent"),
    ).toBe(true);
  });

  it("records nothing for another shop's email", async () => {
    const s = await shop();
    const other = await shop();
    const sent = await inviteMember(other.asOwner, "mechanic", address("otro"));
    expect(await mark(s.asOwner, sent.emailId!, "sent")).toBe(false);
  });

  it("is recorded by the database, never named by a member", async () => {
    const s = await shop();
    const admin = await member(s.id, "admin");
    const sent = await inviteMember(admin, "mechanic", address("remite"));
    const r = await owner.query(
      "SELECT sent_by FROM invitation_emails WHERE id = $1",
      [sent.emailId],
    );
    expect(r.rows[0].sent_by).toBe(admin.profileId);
    const named = await withShop(
      s.asOwner,
      (db) =>
        db.$executeRaw`INSERT INTO invitation_emails (shop_id, invitation_id, token_hash, sent_by)
        VALUES (${s.id}::uuid, ${sent.id}::uuid, ${hashToken(randomUUID())}, ${s.ownerId}::uuid)`,
    ).then(
      () => null,
      (e) => sqlState(e),
    );
    expect(named).toBe("42501");
  });

  it("alone records its answer: another member is refused", async () => {
    const s = await shop();
    const admin = await member(s.id, "admin");
    const sent = await inviteMember(admin, "mechanic", address("ajeno"));
    expect(await mark(s.asOwner, sent.emailId!, "failed")).toBe("MB003");
    expect(await mark(admin, sent.emailId!, "sent")).toBe(true);
  });

  it("the owner connection records an answer too", async () => {
    const s = await shop();
    const sent = await inviteMember(s.asOwner, "mechanic", address("sistema"));
    const r = await owner.query(
      "UPDATE invitation_emails SET status = 'failed' WHERE id = $1",
      [sent.emailId],
    );
    expect(r.rowCount).toBe(1);
  });
});

describe("an email stuck in pending", () => {
  // An email invitation whose only email is still pending since `minutesAgo`.
  async function stuck(minutesAgo: number) {
    const s = await shop();
    const id = (
      await insertInvitation(s.id, s.ownerId, { email: address("trabada") })
    ).rows[0].id;
    await pendingSince(s.id, id, minutesAgo);
    return (await listTeam(s.asOwner)).invitations[0];
  }

  it("after a few minutes counts as failed: 'No se pudo enviar', with Reintentar", async () => {
    expect(await stuck(6)).toMatchObject({ emailFailed: true });
  });

  it("while it is recent, still counts as on its way", async () => {
    expect(await stuck(1)).toMatchObject({ emailFailed: false });
  });

  it("leaves the hourly limit: only the recent ones count", async () => {
    const s = await shop();
    const first = await inviteMember(s.asOwner, "mechanic", address("cupo"));
    for (let n = 0; n < INVITATION_EMAILS_PER_HOUR; n++)
      await pendingSince(s.id, first.id, 10);
    await expect(
      inviteMember(s.asOwner, "mechanic", address("cabe")),
    ).resolves.toMatchObject({ email: expect.any(String) });
    for (let n = 0; n < INVITATION_EMAILS_PER_HOUR; n++)
      await pendingSince(s.id, first.id, 1);
    await expect(
      inviteMember(s.asOwner, "mechanic", address("lleno")),
    ).rejects.toMatchObject({ reason: "limit" });
  });
});

describe("a resend changes the link the moment it exists (N3)", () => {
  it("the new link works at once and the old one is replaced; the email's answer changes nothing", async () => {
    const s = await shop();
    const email = address("cambio");
    const first = await inviteMember(s.asOwner, "mechanic", email);
    await deliverInvitationEmail(s.asOwner, first.emailId!, async () => {});
    const again = await resendInvitation(s.asOwner, first.id);
    expect((await offerOf(again.token)).email).toBe(email);
    await expect(offerOf(first.token)).rejects.toMatchObject({
      reason: "replaced",
    });
    await deliverInvitationEmail(s.asOwner, again.emailId, async () => {});
    expect((await offerOf(again.token)).email).toBe(email);
    await expect(offerOf(first.token)).rejects.toMatchObject({
      reason: "replaced",
    });
  });

  it("when the send fails, the old link keeps working and the new one never does", async () => {
    const s = await shop();
    const email = address("falla");
    const first = await inviteMember(s.asOwner, "mechanic", email);
    await deliverInvitationEmail(s.asOwner, first.emailId!, async () => {});
    const again = await resendInvitation(s.asOwner, first.id);
    await expect(
      deliverInvitationEmail(s.asOwner, again.emailId, () =>
        Promise.reject(new Error("Resend refused")),
      ),
    ).rejects.toThrow("Resend refused");
    expect((await offerOf(first.token)).email).toBe(email);
    // Its email failed: the link went back to the one that was sent.
    await expect(offerOf(again.token)).rejects.toMatchObject({
      reason: "not_found",
    });
    const joiner = await person("Ñ con el enlace viejo", email);
    await acceptInvitation(joiner, first.token, email);
  });
});

// Resolves once another backend waits on a lock `holder` holds: the call under test reached its lock.
async function blockedOn(holder: pg.PoolClient) {
  const pid = (await holder.query("SELECT pg_backend_pid() AS pid")).rows[0]
    .pid as number;
  for (const until = Date.now() + 10_000; Date.now() < until;) {
    const r = await owner.query(
      "SELECT 1 FROM pg_stat_activity WHERE $1::int = ANY (pg_blocking_pids(pid))",
      [pid],
    );
    if (r.rowCount) return;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error("Nothing waited on the held lock.");
}

describe("at the same time", () => {
  // The app's locks serialize these two; the index alone answers in "through the app" above.
  it("two invitations to one address: one invitation, and the other is told it exists", async () => {
    const s = await shop();
    const email = address("dos");
    const results = await Promise.allSettled([
      inviteMember(s.asOwner, "mechanic", email),
      inviteMember(s.asOwner, "reception", email),
    ]);
    const refused = results.filter((r) => r.status === "rejected");
    expect(refused).toHaveLength(1);
    expect((refused[0] as PromiseRejectedResult).reason).toBeInstanceOf(
      InviteEmailError,
    );
    expect((refused[0] as PromiseRejectedResult).reason).toMatchObject({
      reason: "pending",
    });
    const n = await owner.query(
      "SELECT count(*)::int AS n FROM invitations WHERE shop_id = $1 AND email = $2",
      [s.id, email],
    );
    expect(n.rows[0].n).toBe(1);
  });

  it("two people accept their own links to one shop at once: both are in", async () => {
    const s = await shop();
    for (let round = 0; round < 3; round++) {
      const a = await inviteMember(s.asOwner, "mechanic");
      const b = await inviteMember(s.asOwner, "reception");
      const [pa, pb] = [await person("Ñ uno"), await person("Ñ dos")];
      await Promise.all([
        acceptInvitation(pa, a.token),
        acceptInvitation(pb, b.token),
      ]);
    }
    const n = await owner.query(
      "SELECT count(*)::int AS n FROM memberships WHERE shop_id = $1",
      [s.id],
    );
    expect(n.rows[0].n).toBe(7);
  });

  it("two resends: both go out, the one written last holds the link, and the answers change nothing", async () => {
    const s = await shop();
    const email = address("reenvios");
    const first = await inviteMember(s.asOwner, "mechanic", email);
    await deliverInvitationEmail(s.asOwner, first.emailId!, async () => {});
    const [one, two] = await Promise.all([
      resendInvitation(s.asOwner, first.id),
      resendInvitation(s.asOwner, first.id),
    ]);
    // The invitation's row serializes them: the last one written holds the link.
    const held = await owner.query(
      "SELECT token_hash FROM invitations WHERE id = $1",
      [first.id],
    );
    const [newer, older] =
      held.rows[0].token_hash === hashToken(one.token)
        ? [one, two]
        : [two, one];
    const settled = async () => {
      expect((await offerOf(newer.token)).email).toBe(email);
      for (const old of [first.token, older.token])
        await expect(offerOf(old)).rejects.toMatchObject({
          reason: "replaced",
        });
    };
    await settled();
    // The older email's answer comes back last; it cannot take the link back.
    await deliverInvitationEmail(s.asOwner, newer.emailId, async () => {});
    await deliverInvitationEmail(s.asOwner, older.emailId, async () => {});
    await settled();
  });

  it("two emails answering at the same moment: the older one never takes the link back", async () => {
    const s = await shop();
    const email = address("cruzados");
    const first = await inviteMember(s.asOwner, "mechanic", email);
    await deliverInvitationEmail(s.asOwner, first.emailId!, async () => {});
    const older = await resendInvitation(s.asOwner, first.id);
    const newer = await resendInvitation(s.asOwner, first.id);
    const sent = "UPDATE invitation_emails SET status = 'sent' WHERE id = $1";
    const a = await owner.connect();
    const b = await owner.connect();
    try {
      // The newer email's answer holds the invitation, uncommitted, while the older one's arrives.
      await a.query("BEGIN");
      await a.query(sent, [newer.emailId]);
      const late = b.query(sent, [older.emailId]);
      await blockedOn(a);
      await a.query("COMMIT");
      await late;
    } finally {
      a.release();
      b.release();
    }
    expect((await offerOf(newer.token)).email).toBe(email);
    await expect(offerOf(older.token)).rejects.toMatchObject({
      reason: "replaced",
    });
  });

  // An expired invitation is no longer open: a resend of it takes no lock on its row.
  it("a resend of an expired invitation never holds its row while a new one waits on it", async () => {
    const s = await shop();
    const expired = (
      await insertInvitation(s.id, s.ownerId, {
        email: address("vieja"),
        created_at: new Date(Date.now() - 8 * 86_400_000),
        expires_at: new Date(Date.now() - 86_400_000),
      })
    ).rows[0].id;
    const shopHolder = await owner.connect();
    const probe = await owner.connect();
    try {
      await shopHolder.query("BEGIN");
      await shopHolder.query("SELECT 1 FROM shops WHERE id = $1 FOR UPDATE", [
        s.id,
      ]);
      const resend = resendInvitation(s.asOwner, expired).catch((e) => e);
      await blockedOn(shopHolder);
      await probe.query("BEGIN");
      const free = await probe
        .query("SELECT 1 FROM invitations WHERE id = $1 FOR UPDATE NOWAIT", [
          expired,
        ])
        .then(
          () => true,
          () => false,
        );
      await probe.query("ROLLBACK");
      await shopHolder.query("COMMIT");
      expect(free).toBe(true);
      expect(await resend).toMatchObject({
        name: "RowChangedError",
        change: { row: "invitation", now: "expired" },
      });
    } finally {
      shopHolder.release();
      probe.release();
    }
  });

  // Near the expiry moment a resend may still hold the row: the new invitation waits for it before the shop.
  it("a new invitation takes the rows it may supersede before the shop", async () => {
    const s = await shop();
    const email = address("orden");
    const expired = (
      await insertInvitation(s.id, s.ownerId, {
        email,
        created_at: new Date(Date.now() - 8 * 86_400_000),
        expires_at: new Date(Date.now() - 86_400_000),
      })
    ).rows[0].id;
    const rowHolder = await owner.connect();
    const probe = await owner.connect();
    try {
      await rowHolder.query("BEGIN");
      await rowHolder.query(
        "SELECT 1 FROM invitations WHERE id = $1 FOR UPDATE",
        [expired],
      );
      const invite = inviteMember(s.asOwner, "mechanic", email);
      await blockedOn(rowHolder);
      await probe.query("BEGIN");
      const free = await probe
        .query("SELECT 1 FROM shops WHERE id = $1 FOR UPDATE NOWAIT", [s.id])
        .then(
          () => true,
          () => false,
        );
      await probe.query("ROLLBACK");
      await rowHolder.query("COMMIT");
      expect(free).toBe(true);
      expect((await invite).email).toBe(email);
    } finally {
      rowHolder.release();
      probe.release();
    }
  });

  it("a resend while the person accepts: the resend waits, then finds it accepted", async () => {
    const s = await shop();
    const email = address("acepta");
    const first = await inviteMember(s.asOwner, "mechanic", email);
    const joiner = await person("Ñ acepta ya", email);
    // The acceptance holds the invitation's row, as acceptInvitation does.
    const c = await owner.connect();
    try {
      await c.query("BEGIN");
      await c.query("SELECT 1 FROM invitations WHERE id = $1 FOR UPDATE", [
        first.id,
      ]);
      await c.query("SELECT 1 FROM shops WHERE id = $1 FOR UPDATE", [s.id]);
      const resend = resendInvitation(s.asOwner, first.id).then(
        () => "resent",
        (e: unknown) => e,
      );
      await blockedOn(c);
      await c.query("SELECT set_config('app.profile_id', $1, true)", [joiner]);
      await c.query(
        "UPDATE invitations SET accepted_at = now(), accepted_by = $2 WHERE id = $1",
        [first.id, joiner],
      );
      await c.query(
        "INSERT INTO memberships (shop_id, profile_id, role) VALUES ($1, $2, 'mechanic')",
        [s.id, joiner],
      );
      await c.query("COMMIT");
      expect(await resend).toMatchObject({
        name: "RowChangedError",
        change: { row: "invitation", now: "accepted" },
      });
    } finally {
      c.release();
    }
  });

  // Accepting takes the invitation, then the shop; the resend's "sent" answer takes them in that order too.
  it("a resend's email answers while the person accepts with its link: both finish", async () => {
    const s = await shop();
    const email = address("cruce");
    const first = await inviteMember(s.asOwner, "mechanic", email);
    await deliverInvitationEmail(s.asOwner, first.emailId!, async () => {});
    const again = await resendInvitation(s.asOwner, first.id);
    const joiner = await person("Ñ acepta en el cruce", email);
    const c = await owner.connect();
    try {
      await c.query("BEGIN");
      await c.query("SELECT 1 FROM invitations WHERE id = $1 FOR UPDATE", [
        first.id,
      ]);
      await c.query("SELECT 1 FROM shops WHERE id = $1 FOR UPDATE", [s.id]);
      const marked = deliverInvitationEmail(
        s.asOwner,
        again.emailId,
        async () => {},
      );
      await blockedOn(c);
      await c.query("SELECT set_config('app.profile_id', $1, true)", [joiner]);
      await c.query(
        "UPDATE invitations SET accepted_at = now(), accepted_by = $2 WHERE id = $1",
        [first.id, joiner],
      );
      await c.query(
        "INSERT INTO memberships (shop_id, profile_id, role) VALUES ($1, $2, 'mechanic')",
        [s.id, joiner],
      );
      await c.query("COMMIT");
      await marked;
    } finally {
      c.release();
    }
    const state = await owner.query(
      `SELECT i.accepted_by, i.token_hash, e.status FROM invitations i
       JOIN invitation_emails e ON e.id = $2 WHERE i.id = $1`,
      [first.id, again.emailId],
    );
    expect(state.rows[0]).toEqual({
      accepted_by: joiner,
      token_hash: hashToken(again.token),
      status: "sent",
    });
  });

  it("a resend, then the person tries the link they had: replaced; the new one gets them in, and its email's answer changes nothing", async () => {
    const s = await shop();
    const email = address("tenia");
    const first = await inviteMember(s.asOwner, "mechanic", email);
    await deliverInvitationEmail(s.asOwner, first.emailId!, async () => {});
    const again = await resendInvitation(s.asOwner, first.id);
    const joiner = await person("Ñ con su enlace", email);
    await expect(
      acceptInvitation(joiner, first.token, email),
    ).rejects.toMatchObject({ reason: "replaced" });
    await acceptInvitation(joiner, again.token, email);
    await deliverInvitationEmail(s.asOwner, again.emailId, async () => {});
    const row = await owner.query(
      "SELECT accepted_by, token_hash FROM invitations WHERE id = $1",
      [first.id],
    );
    expect(row.rows[0]).toEqual({
      accepted_by: joiner,
      token_hash: hashToken(again.token),
    });
  });
});
