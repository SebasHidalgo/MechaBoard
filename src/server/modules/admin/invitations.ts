import "server-only";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import {
  AdminInvitationError,
  AdminOnlyError,
  type OperatorContext,
  withOperator,
} from "@/server/db";
import { logFailure, logStep } from "@/server/log";
import { hashToken } from "@/server/modules/invitations/accept";
import { normalizeEmail } from "@/server/modules/people/profile";
import { HISTORY_SIZES, historyWindow, shownRange } from "@/shared/history";

// Administración's platform data, as app_operator: the database checks the list and the second factor.

// Guillermo's (answer 5), and the database's own: app.shop_invitations_per_day(), app.shop_invitation_emails_per_hour().
export const SHOP_INVITATIONS_PER_DAY = 20;
export const SHOP_INVITATION_EMAILS_PER_HOUR = 20;

const newToken = () => randomBytes(32).toString("base64url");
const uuid = z.uuid();
const name = z.string().trim().min(2).max(120);

const email = z.preprocess(
  (v) => normalizeEmail(String(v ?? "")),
  z.email().max(254),
);
const pilotRequestId = z.uuid().optional();

// A new person's names them; an existing account's asks only for the shop (docs/tenancy.md, "Shop invitations").
export const invitationDraft = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("new_person"),
    email,
    personName: name,
    shopName: name,
    pilotRequestId,
  }),
  z.object({
    kind: z.literal("existing_account"),
    email,
    shopName: name,
    pilotRequestId,
  }),
]);
export type InviteeKind = z.infer<typeof invitationDraft>["kind"];

// What Invitar's form sends: a name only matters once the address turns out to be a new person's.
export const typedInvitation = z.object({
  email,
  personName: z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
    name.optional(),
  ),
  shopName: name,
  pilotRequestId: z.preprocess(
    (v) => (v === "" ? undefined : v),
    pilotRequestId,
  ),
});

type Tx = Parameters<Parameters<typeof withOperator>[1]>[0];

// What the database says the address is; null without a listed admin's second factor.
async function kindOf(tx: Tx, address: string) {
  const [r] = await tx.$queryRaw<{ kind: InviteeKind | "admin" | null }[]>`
    SELECT app.admin_address_kind(${address}) AS kind`;
  return r.kind;
}

export const addressKind = (ctx: OperatorContext, address: string) =>
  withOperator(ctx, (tx) => kindOf(tx, normalizeEmail(address)));

// The hour's emails as the database's guard counts them: sent, or pending under 5 minutes.
async function assertEmailQuota(tx: Tx) {
  await tx.$queryRaw`SELECT 1 FROM (SELECT pg_advisory_xact_lock(hashtext('shop_invitation_emails:hour'))) l`;
  const [n] = await tx.$queryRaw<{ n: number }[]>`
    SELECT count(*)::int AS n FROM shop_invitation_emails
    WHERE sent_at > now() - interval '1 hour'
      AND (status = 'sent' OR (status = 'pending' AND sent_at >= now() - interval '5 minutes'))`;
  if (n.n >= SHOP_INVITATION_EMAILS_PER_HOUR)
    throw new AdminInvitationError("email_limit");
}

// The email goes out after the commit (deliverShopInvitation); the address is the database's to keep only once.
export async function inviteToOpenShop(
  ctx: OperatorContext,
  input: z.input<typeof invitationDraft>,
) {
  const d = invitationDraft.parse(input);
  const personName = d.kind === "new_person" ? d.personName : null;
  const token = newToken();
  return withOperator(ctx, async (tx) => {
    // The guard's locks, in its order: the day's, then the address's.
    await tx.$queryRaw`SELECT 1 FROM (SELECT pg_advisory_xact_lock(hashtext('shop_invitations:day'))) l`;
    const [day] = await tx.$queryRaw<{ n: number }[]>`
      SELECT count(*)::int AS n FROM shop_invitations WHERE created_at > now() - interval '24 hours'`;
    if (day.n >= SHOP_INVITATIONS_PER_DAY)
      throw new AdminInvitationError("daily_limit");
    await tx.$queryRaw`SELECT 1 FROM (SELECT pg_advisory_xact_lock(hashtext(${`shop_invitation:${d.email}`}))) l`;
    const [open] = await tx.$queryRaw<{ n: number }[]>`
      SELECT count(*)::int AS n FROM shop_invitations
      WHERE email = ${d.email} AND used_at IS NULL AND revoked_at IS NULL AND expires_at > now()`;
    if (open.n > 0) throw new AdminInvitationError("open");
    const found = await kindOf(tx, d.email);
    if (found === "admin") throw new AdminOnlyError("admin_only");
    if (found !== null && found !== d.kind)
      throw new AdminInvitationError("kind");
    await assertEmailQuota(tx);
    const [inv] = await tx.$queryRaw<{ id: string; expires_at: Date }[]>`
      INSERT INTO shop_invitations (email, kind, person_name, shop_name, token_hash, pilot_request_id)
      VALUES (${d.email}, ${d.kind}::shop_invitation_kind, ${personName}, ${d.shopName}, ${hashToken(token)},
              ${d.pilotRequestId ?? null}::uuid)
      RETURNING id, expires_at`;
    const [mail] = await tx.$queryRaw<{ id: string }[]>`
      INSERT INTO shop_invitation_emails (invitation_id, token_hash)
      VALUES (${inv.id}::uuid, ${hashToken(token)}) RETURNING id`;
    return {
      invitationId: inv.id,
      emailId: mail.id,
      token,
      email: d.email,
      kind: d.kind,
      personName,
      shopName: d.shopName,
      expiresAt: inv.expires_at,
    };
  });
}

// A fresh link on a new email row; the invitation takes it once that email is out (shop_invitation_emails_log).
export async function resendShopInvitation(
  ctx: OperatorContext,
  invitationId: string,
) {
  const id = uuid.parse(invitationId);
  const token = newToken();
  return withOperator(ctx, async (tx) => {
    const [inv] = await tx.$queryRaw<
      {
        email: string;
        kind: InviteeKind;
        person_name: string | null;
        shop_name: string;
        expires_at: Date;
      }[]
    >`SELECT email, kind, person_name, shop_name, expires_at FROM shop_invitations
      WHERE id = ${id}::uuid AND used_at IS NULL AND revoked_at IS NULL AND expires_at > now()
      FOR UPDATE`;
    if (!inv) throw new AdminInvitationError("changed");
    await assertEmailQuota(tx);
    const [mail] = await tx.$queryRaw<{ id: string }[]>`
      INSERT INTO shop_invitation_emails (invitation_id, token_hash)
      VALUES (${id}::uuid, ${hashToken(token)}) RETURNING id`;
    return {
      invitationId: id,
      emailId: mail.id,
      token,
      email: inv.email,
      kind: inv.kind,
      personName: inv.person_name,
      shopName: inv.shop_name,
      expiresAt: inv.expires_at,
    };
  });
}

// Sends outside any transaction, then records the answer; a failure to record never changes the send's outcome.
export async function deliverShopInvitation(
  ctx: OperatorContext,
  emailId: string,
  send: () => Promise<unknown>,
) {
  const id = uuid.parse(emailId);
  const mark = async (status: "sent" | "failed") => {
    try {
      const [r] = await withOperator(
        ctx,
        (tx) => tx.$queryRaw<{ recorded: boolean }[]>`
          SELECT app.record_shop_invitation_email(${id}::uuid, ${status}::invitation_email_status) AS recorded`,
      );
      if (!r.recorded) logStep("shop_invitation_email.unrecorded", { status });
    } catch (e) {
      logFailure("shop_invitation_email.unrecorded", {
        status,
        reason: e instanceof Error ? e.name : "unknown",
      });
    }
  };
  try {
    await send();
  } catch (e) {
    await mark("failed");
    throw e;
  }
  await mark("sent");
}

// Only an open one; the database dates it and names who did it.
export async function revokeShopInvitation(
  ctx: OperatorContext,
  invitationId: string,
) {
  const id = uuid.parse(invitationId);
  const n = await withOperator(
    ctx,
    (tx) => tx.$executeRaw`
      UPDATE shop_invitations SET revoked_at = now()
      WHERE id = ${id}::uuid AND used_at IS NULL AND revoked_at IS NULL`,
  );
  if (n !== 1) throw new AdminInvitationError("changed");
}

export type AdminInvitation = {
  id: string;
  email: string;
  kind: InviteeKind;
  personName: string | null;
  shopName: string;
  createdAt: Date;
  expiresAt: Date;
  usedAt: Date | null;
  revokedAt: Date | null;
  // The last email's answer; one pending past 5 minutes never left (a send outlives no request).
  emailStatus: "pending" | "sent" | "failed" | null;
  emailAt: Date | null;
};

// How many rows each of Administración's lists shows, newest first; a page at its cap says so.
export const ADMIN_LISTS = {
  invitations: 300,
  requests: 300,
  shops: 500,
} as const;

export async function listShopInvitations(ctx: OperatorContext) {
  const rows = await withOperator(
    ctx,
    (tx) => tx.$queryRaw<AdminInvitation[]>`
      SELECT i.id, i.email, i.kind, i.person_name AS "personName", i.shop_name AS "shopName",
             i.created_at AS "createdAt", i.expires_at AS "expiresAt", i.used_at AS "usedAt",
             i.revoked_at AS "revokedAt",
             CASE WHEN e.status = 'pending' AND e.sent_at < now() - interval '5 minutes' THEN 'failed'
                  ELSE e.status::text END AS "emailStatus",
             e.sent_at AS "emailAt"
      FROM shop_invitations i
      LEFT JOIN LATERAL (
        SELECT status, sent_at FROM shop_invitation_emails
        WHERE invitation_id = i.id ORDER BY sent_at DESC, id DESC LIMIT 1
      ) e ON true
      ORDER BY i.created_at DESC
      LIMIT ${ADMIN_LISTS.invitations}`,
  );
  const now = Date.now();
  return {
    pending: rows.filter(
      (i) => !i.usedAt && !i.revokedAt && i.expiresAt.getTime() > now,
    ),
    accepted: rows.filter((i) => i.usedAt),
    closed: rows.filter(
      (i) => !i.usedAt && (i.revokedAt || i.expiresAt.getTime() <= now),
    ),
  };
}

type AdminPilotRequest = {
  id: string;
  createdAt: Date;
  name: string;
  shop: string;
  whatsapp: string;
  mechanics: string;
  clientSince: Date | null;
  // An invitation came from it, whatever became of it.
  invited: boolean;
};

export const listPilotRequests = (ctx: OperatorContext) =>
  withOperator(
    ctx,
    (tx) => tx.$queryRaw<AdminPilotRequest[]>`
      SELECT r.id, r.created_at AS "createdAt", r.name, r.shop, r.whatsapp, r.mechanics,
             r.client_since AS "clientSince",
             EXISTS (SELECT 1 FROM shop_invitations i WHERE i.pilot_request_id = r.id) AS invited
      FROM pilot_requests r
      ORDER BY r.created_at DESC
      LIMIT ${ADMIN_LISTS.requests}`,
  );

// One request, to fill an invitation's names from it.
export async function pilotRequest(ctx: OperatorContext, requestId: string) {
  const id = uuid.safeParse(requestId);
  if (!id.success) return null;
  const [r] = await withOperator(
    ctx,
    (tx) =>
      tx.$queryRaw<
        { id: string; createdAt: Date; name: string; shop: string }[]
      >`SELECT id, created_at AS "createdAt", name, shop FROM pilot_requests WHERE id = ${id.data}::uuid`,
  );
  return r ?? null;
}

// «Invitar de nuevo»: what a revoked or expired invitation said, to write it again.
export async function invitationToRepeat(
  ctx: OperatorContext,
  invitationId: string,
) {
  const id = uuid.safeParse(invitationId);
  if (!id.success) return null;
  const [r] = await withOperator(
    ctx,
    (tx) => tx.$queryRaw<
      {
        kind: InviteeKind;
        email: string;
        personName: string | null;
        shopName: string;
        pilotRequestId: string | null;
      }[]
    >`SELECT kind, email, person_name AS "personName", shop_name AS "shopName",
             pilot_request_id AS "pilotRequestId"
      FROM shop_invitations
      WHERE id = ${id.data}::uuid AND used_at IS NULL
        AND (revoked_at IS NOT NULL OR expires_at <= now())`,
  );
  return r ?? null;
}

export const listShops = (ctx: OperatorContext) =>
  withOperator(
    ctx,
    (tx) => tx.$queryRaw<
      { id: string; name: string; createdAt: Date; ownerEmails: string[] }[]
    >`SELECT id, name, created_at AS "createdAt", owner_emails AS "ownerEmails"
      FROM app.admin_shops()
      LIMIT ${ADMIN_LISTS.shops}`,
  );

// «Invitarle a otro taller»: the shop's name and its owners' addresses, from its row in Talleres.
export async function shopToInviteFrom(ctx: OperatorContext, shopId: string) {
  const id = uuid.safeParse(shopId);
  if (!id.success) return null;
  const [s] = await withOperator(
    ctx,
    (tx) => tx.$queryRaw<{ name: string; ownerEmails: string[] }[]>`
      SELECT name, owner_emails AS "ownerEmails" FROM app.admin_shops() WHERE id = ${id.data}::uuid`,
  );
  return s ?? null;
}

export type AdminLogEntry = {
  seq: number;
  createdAt: Date;
  action:
    | "invitation.created"
    | "invitation.sent"
    | "invitation.resent"
    | "invitation.revoked"
    | "invitation.used";
  actorName: string | null;
  invitationId: string | null;
  shopName: string | null;
  emailMasked: string | null;
  // In full from the invitation while it exists: the log itself keeps it masked (/privacidad).
  email: string | null;
  invitationGone: boolean;
  // Where its shop is listed: the open shop's row in Talleres, or the invitation's in Invitaciones.
  shopId: string | null;
  invitationListed: boolean;
};

// Newest first, a page at a time as Historial (F2-F); the names only of the people the log names (app.admin_names).
export const adminLog = (
  ctx: OperatorContext,
  {
    page = 1,
    size = HISTORY_SIZES[0],
  }: { page?: number; size?: number | "todos" } = {},
) =>
  withOperator(
    ctx,
    async (tx) => {
      const [{ total }] = await tx.$queryRaw<{ total: number }[]>`
        SELECT count(*)::int AS total FROM admin_events`;
      const w = historyWindow(total, page, size);
      const events = await tx.$queryRaw<
        (Omit<AdminLogEntry, "actorName"> & { actorId: string | null })[]
      >`SELECT e.seq, e.created_at AS "createdAt", e.action, e.actor_id AS "actorId",
             e.invitation_id AS "invitationId", e.shop_name AS "shopName", e.email_masked AS "emailMasked",
             i.email, (e.invitation_id IS NOT NULL AND i.id IS NULL) AS "invitationGone",
             s.id AS "shopId", (listed.id IS NOT NULL) AS "invitationListed"
      FROM admin_events e LEFT JOIN shop_invitations i ON i.id = e.invitation_id
      LEFT JOIN (SELECT id FROM app.admin_shops() LIMIT ${ADMIN_LISTS.shops}) s ON s.id = i.opened_shop_id
      LEFT JOIN (SELECT id FROM shop_invitations ORDER BY created_at DESC LIMIT ${ADMIN_LISTS.invitations}) listed
        ON listed.id = i.id
      ORDER BY e.seq DESC LIMIT ${w.take} OFFSET ${w.skip}`;
      const ids = [
        ...new Set(events.flatMap((e) => (e.actorId ? [e.actorId] : []))),
      ];
      const names = new Map(
        (
          await tx.$queryRaw<{ id: string; name: string }[]>`
            SELECT id, name FROM app.admin_names(${ids}::uuid[])`
        ).map((n) => [n.id, n.name]),
      );
      return {
        entries: events.map(({ actorId, ...e }) => ({
          ...e,
          actorName: actorId ? (names.get(actorId) ?? null) : null,
        })),
        page: w.page,
        size: w.take,
        total,
        pages: w.pages,
        ...shownRange(w.skip, events.length),
        capped: w.capped,
      };
    },
    // The count and the page from one snapshot, as Historial's.
    { snapshot: true },
  );
