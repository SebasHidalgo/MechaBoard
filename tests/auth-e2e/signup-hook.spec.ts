import { createHash } from "node:crypto";
import pg from "pg";
import { latestCode, registerShop } from "../support/auth";
import { choose } from "../support/select";
import { expect, test } from "../support/test";

// Auth itself refuses an account with no invitation (docs/tenancy.md, "Sign-in codes"): the hook runs on the local stack too.
const db = new pg.Pool({ connectionString: process.env.DIRECT_URL });
test.afterAll(() => db.end());

const AUTH = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1`;
const headers = {
  apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
  "Content-Type": "application/json",
};
const direct = (path: string, body: unknown) =>
  fetch(`${AUTH}/${path}`, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
const accounts = async (email: string) =>
  (
    await db.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM auth.users WHERE email = lower($1)",
      [email],
    )
  ).rows[0].n;

test("Auth, asked directly with the publishable key, makes no account for an address with no invitation", async () => {
  const email = `directo+${Date.now()}@mechaboard.test`;
  const otp = await direct("otp", { email, create_user: true });
  expect(otp.status).toBe(403);
  expect(await otp.text()).toContain("invitaci");
  const signup = await direct("signup", {
    email,
    password: "Una-clave-larga-123",
  });
  expect(signup.status).toBe(403);
  expect(await accounts(email)).toBe(0);
  // The refusal stops the email too.
  await new Promise((s) => setTimeout(s, 1500));
  const r = await fetch(
    `${process.env.MAILPIT_URL}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`,
  );
  expect(((await r.json()) as { messages?: unknown[] }).messages ?? []).toEqual(
    [],
  );
});

test("a shop invitation's own address still makes its account by code, and only after the server allowed nothing else", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const email = `invitada+${Date.now()}@mechaboard.test`;
  await registerShop(page, email, "Invitada Ñ", "Taller Gancho");
  expect(await accounts(email)).toBe(1);
});

test("a team link makes a new address's account by code: the server records the allowance Auth's hook finds", async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  const owner = await (await browser.newContext()).newPage();
  await registerShop(
    owner,
    `dueno-gancho+${Date.now()}@mechaboard.test`,
    "Dueño Gancho",
    "Taller Gancho Equipo",
  );
  await owner.goto("/app/ajustes/equipo");
  await owner.getByRole("radio", { name: "Por enlace" }).click();
  await choose(owner, "Rol de la persona invitada", "Mecánico");
  await owner.getByRole("button", { name: "Crear enlace" }).click();
  const link = new URL(
    await owner.getByLabel("Enlace de invitación").inputValue(),
  ).pathname;
  await owner.context().close();

  const email = `mecanico-gancho+${Date.now()}@mechaboard.test`;
  await page.goto(link);
  await page.getByLabel("Correo").fill(email);
  await page.getByRole("button", { name: "Enviarme un código" }).click();
  await page.getByLabel("Código").fill(await latestCode(email));
  await expect(page).toHaveURL(/\/entrar\/nombre/, { timeout: 15_000 });
  expect(await accounts(email)).toBe(1);
  const sha = (text: string) => createHash("sha256").update(text).digest("hex");
  const { rows } = await db.query(
    "SELECT email_hash FROM signup_allowances WHERE link_hash = $1",
    [sha(decodeURIComponent(link.split("/").pop()!))],
  );
  expect(rows).toEqual([{ email_hash: sha(email) }]);
});
