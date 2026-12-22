import pg from "pg";
import {
  latestCode,
  revokeShopInvitation,
  shopInvitationLink,
} from "../support/auth";
import { expect, test } from "../support/test";

const db = new pg.Pool({ connectionString: process.env.DIRECT_URL });
// The app's own login, which switches to the job's role as withJob does.
const runtime = new pg.Pool({ connectionString: process.env.DATABASE_URL });
test.afterAll(() => Promise.all([db.end(), runtime.end()]));

const count = async (sql: string, values: unknown[]) =>
  (await db.query<{ n: number }>(sql, values)).rows[0].n;

// What Auth keeps of one account, in Supabase's own schema (amendment 5).
const left = async (id: string, sessions: string[]) => ({
  users: await count(
    "SELECT count(*)::int AS n FROM auth.users WHERE id = $1",
    [id],
  ),
  identities: await count(
    "SELECT count(*)::int AS n FROM auth.identities WHERE user_id = $1",
    [id],
  ),
  sessions: await count(
    "SELECT count(*)::int AS n FROM auth.sessions WHERE user_id = $1",
    [id],
  ),
  refreshTokens: await count(
    "SELECT count(*)::int AS n FROM auth.refresh_tokens WHERE user_id = $1::text OR session_id = ANY($2::uuid[])",
    [id, sessions],
  ),
  amrClaims: await count(
    "SELECT count(*)::int AS n FROM auth.mfa_amr_claims WHERE session_id = ANY($1::uuid[])",
    [sessions],
  ),
  factors: await count(
    "SELECT count(*)::int AS n FROM auth.mfa_factors WHERE user_id = $1",
    [id],
  ),
});

test("an account that kept only its address goes whole after 30 days: its sign-ins and its factor too", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const email = `vacia+${Date.now()}@mechaboard.test`;
  // Only an invitation's link makes an account now; annulled, nothing keeps it.
  const link = await shopInvitationLink(email);
  await page.goto(link);
  await page.getByRole("button", { name: "Enviarme un código" }).click();
  await page.getByLabel("Código").fill(await latestCode(email, 0));
  await expect(page).toHaveURL(/\/registro\//, { timeout: 15_000 });
  await revokeShopInvitation(link);

  const {
    rows: [{ id }],
  } = await db.query<{ id: string }>(
    `UPDATE auth.users SET created_at = now() - interval '31 days', last_sign_in_at = now() - interval '31 days'
     WHERE email = $1 RETURNING id`,
    [email],
  );
  await db.query(
    `INSERT INTO auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at)
     VALUES (gen_random_uuid(), $1, 'Celular', 'totp', 'unverified', now(), now())`,
    [id],
  );
  const sessions = (
    await db.query<{ id: string }>(
      "SELECT id FROM auth.sessions WHERE user_id = $1",
      [id],
    )
  ).rows.map((r) => r.id);
  const before = await left(id, sessions);
  expect(before).toMatchObject({ users: 1, identities: 1, factors: 1 });
  expect(before.sessions).toBeGreaterThan(0);
  expect(before.refreshTokens).toBeGreaterThan(0);

  // The daily job's step, as the job runs it: app_job, for the account_cleanup kind only.
  const job = await runtime.connect();
  try {
    await job.query("BEGIN");
    await job.query(
      "SELECT set_config('app.job_kind', 'account_cleanup', true), set_config('role', 'app_job', true)",
    );
    const { rows } = await job.query<{ n: number }>(
      "SELECT app.delete_empty_accounts() AS n",
    );
    expect(rows[0].n).toBeGreaterThanOrEqual(1);
    await job.query("COMMIT");
  } catch (e) {
    await job.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    job.release();
  }

  expect(await left(id, sessions)).toEqual({
    users: 0,
    identities: 0,
    sessions: 0,
    refreshTokens: 0,
    amrClaims: 0,
    factors: 0,
  });
});
