import { createHash, randomUUID } from "node:crypto";
import pg from "pg";
import { localRuntimeUrl } from "../../../tools/db/runtime-role.mjs";

// The owner's connection (setup and checks) and the app's own, which only switches to a context's role.
export const owner = new pg.Pool({ connectionString: process.env.DIRECT_URL });
export const runtime = new pg.Pool({
  connectionString: localRuntimeUrl(process.env.DIRECT_URL!),
});

export const hash = (token: string) =>
  createHash("sha256").update(token).digest("hex");

export type Context = {
  person?: string | null;
  aal?: string | null;
  job?: string;
  shop?: string;
  // Any other setting of the transaction, as the server sets it (app.replacing).
  settings?: Record<string, string>;
};

// One committed transaction as a context's role: the rows, or the refusal's SQLSTATE.
export async function as(
  role: string,
  ctx: Context,
  sql: string,
  params: unknown[] = [],
): Promise<Record<string, unknown>[] | string> {
  const c = await runtime.connect();
  try {
    await c.query("BEGIN");
    if (role !== "mechaboard_runtime") await c.query(`SET LOCAL ROLE ${role}`);
    if (ctx.person)
      await c.query("SELECT set_config('app.profile_id', $1, true)", [
        ctx.person,
      ]);
    if (ctx.aal)
      await c.query("SELECT set_config('app.aal', $1, true)", [ctx.aal]);
    if (ctx.shop)
      await c.query("SELECT set_config('app.shop_id', $1, true)", [ctx.shop]);
    if (ctx.job)
      await c.query("SELECT set_config('app.job_kind', $1, true)", [ctx.job]);
    for (const [name, value] of Object.entries(ctx.settings ?? {}))
      await c.query("SELECT set_config($1, $2, true)", [name, value]);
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

const people: string[] = [];
const accounts: string[] = [];

// An auth account, verified unless said otherwise; a profile too when it has a name.
export async function account(
  email: string,
  opts: {
    name?: string;
    verified?: boolean;
    createdAt?: Date;
    lastSignInAt?: Date;
  } = {},
) {
  const id = randomUUID();
  accounts.push(id);
  await owner.query(
    "INSERT INTO auth.users (id, email, email_confirmed_at, created_at, last_sign_in_at) VALUES ($1, $2, $3, $4, $5)",
    [
      id,
      email,
      opts.verified === false ? null : new Date(),
      opts.createdAt ?? new Date(),
      opts.lastSignInAt ?? opts.createdAt ?? new Date(),
    ],
  );
  if (opts.name) {
    people.push(id);
    await owner.query(
      "INSERT INTO profiles (id, name, email, created_at) VALUES ($1, $2, $3, $4)",
      [id, opts.name, email.toLowerCase(), opts.createdAt ?? new Date()],
    );
  }
  return id;
}

// A listed platform admin, with a profile and a verified account.
export async function admin(email = `admin-${randomUUID()}@prueba.cr`) {
  const id = await account(email, { name: "Guillermo Ñ" });
  await owner.query("INSERT INTO platform_admins (profile_id) VALUES ($1)", [
    id,
  ]);
  return id;
}

// The kind the database requires: an existing account's when the address has one with a profile.
export const KIND = `(CASE WHEN EXISTS (SELECT 1 FROM auth.users u JOIN profiles p ON p.id = u.id
  WHERE lower(btrim(u.email)) = lower($1::text)) THEN 'existing_account' ELSE 'new_person' END)::shop_invitation_kind`;

// An invitation to open a shop, written as the owner (dates as given, no limits).
export async function shopInvitation(
  createdBy: string,
  email: string,
  opts: {
    token?: string;
    createdAt?: Date;
    expiresAt?: Date;
    pilotRequest?: string | null;
    shopName?: string;
  } = {},
) {
  const token = opts.token ?? randomUUID();
  const created = opts.createdAt ?? new Date();
  const { rows } = await owner.query<{ id: string }>(
    `INSERT INTO shop_invitations (email, kind, person_name, shop_name, token_hash, created_by, created_at, expires_at, pilot_request_id)
     SELECT $1, k.kind, CASE WHEN k.kind = 'new_person' THEN 'Marta Ñúñez' END, $2, $3, $4, $5, $6, $7
     FROM (SELECT ${KIND} AS kind) k RETURNING id`,
    [
      email,
      opts.shopName ?? "Taller Ñandú",
      hash(token),
      createdBy,
      created,
      opts.expiresAt ?? new Date(created.getTime() + 14 * 86_400_000),
      opts.pilotRequest ?? null,
    ],
  );
  return { id: rows[0].id, token, hash: hash(token) };
}

// Everything the helpers made, and the shops their invitations opened.
export async function cleanUp() {
  await owner.query(
    `DELETE FROM shops WHERE id IN (
       SELECT shop_id FROM memberships WHERE profile_id = ANY($1))`,
    [people],
  );
  await owner.query("DELETE FROM shop_invitations WHERE created_by = ANY($1)", [
    people,
  ]);
  await owner.query("DELETE FROM profiles WHERE id = ANY($1)", [people]);
  await owner.query("DELETE FROM auth.users WHERE id = ANY($1)", [accounts]);
  await Promise.all([owner.end(), runtime.end()]);
}
