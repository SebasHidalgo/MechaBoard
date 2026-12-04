import { createHash, randomUUID } from "node:crypto";
import { expect, type BrowserContext, type Page } from "@playwright/test";
import pg from "pg";

// Signing up against the local stack: Mailpit gives the codes.

export async function codes(to: string): Promise<string[]> {
  const r = await fetch(
    `${process.env.MAILPIT_URL}/api/v1/search?query=${encodeURIComponent(`to:"${to}"`)}`,
  );
  const { messages = [] } = (await r.json()) as {
    messages?: { Subject: string }[];
  };
  return messages.map((m) => m.Subject.match(/\b(\d{6})\b/)?.[1] ?? "");
}

// The newest code once more than `seen` emails reached the address.
export async function latestCode(to: string, seen = 0): Promise<string> {
  for (let i = 0; i < 40; i++) {
    const all = await codes(to);
    if (all.length > seen && all[0]) return all[0];
    await new Promise((s) => setTimeout(s, 500));
  }
  throw new Error("No code email arrived in Mailpit");
}

// The code cookie says the last code left over a minute ago: «Otro código» may send, page and server agree.
export async function ageCode(context: BrowserContext) {
  const cookie = (await context.cookies()).find(
    (c) => c.name === "mechaboard_code",
  )!;
  const held = JSON.parse(Buffer.from(cookie.value, "base64url").toString());
  await context.addCookies([
    {
      ...cookie,
      value: Buffer.from(
        JSON.stringify({ ...held, sentAt: held.sentAt - 61_000 }),
      ).toString("base64url"),
    },
  ]);
}

// The sixth digit sends the code; "Entrar" only if not (late scripts): once sent, it is gone.
async function sendCode(page: Page, next: RegExp) {
  const sent = await page.waitForURL(next, { timeout: 3000 }).then(
    () => true,
    () => false,
  );
  if (!sent)
    await page
      .getByRole("button", { name: "Entrar", exact: true })
      .click({ timeout: 2000 })
      .catch(() => {});
  await expect(page).toHaveURL(next, { timeout: 15_000 });
}

// One statement on the local stack's database, as its owner.
async function sql<T>(text: string, values: unknown[] = []) {
  const db = new pg.Client({ connectionString: process.env.DIRECT_URL });
  await db.connect();
  try {
    return (await db.query(text, values)).rows as T[];
  } finally {
    await db.end();
  }
}

// A new person: the email code; from a team link, then the name step (skipping the role question).
export async function signUp(
  page: Page,
  email: string,
  name: string,
  from = "/entrar",
) {
  await page.goto(from);
  await page.getByLabel("Correo").fill(email);
  await page.getByRole("button", { name: "Enviarme un código" }).click();
  await page.getByLabel("Código").fill(await latestCode(email));
  if (from.startsWith("/invitacion/")) {
    await sendCode(page, /\/entrar\/nombre/);
    await page.locator('input[name="name"]').fill(name);
    await page.getByRole("button", { name: "Seguir" }).click();
    return;
  }
  // Without an invitation the account keeps only its address (R2): the name stands in for one's.
  await sendCode(page, /\/sin-taller/);
  await named(email, name);
}

// The profile an invitation's name step makes, written directly: for people a test adds to a shop by hand.
export async function named(email: string, name: string) {
  await sql(
    `INSERT INTO profiles (id, name, email)
     SELECT id, $2::text, lower(email) FROM auth.users WHERE email = lower($1::text)
     ON CONFLICT (id) DO NOTHING`,
    [email, name],
  );
}

const OPERATOR = "operador-e2e@mechaboard.test";

// Administración's invitation to open a shop, written as the database's owner: the link its email carries.
export async function shopInvitationLink(
  email: string,
  shopName = "Taller Ñandú",
  personName = "Persona Ñandú",
  { expired = false } = {},
) {
  await sql(
    `INSERT INTO auth.users (id, email, email_confirmed_at, aud, role, created_at, updated_at)
     SELECT gen_random_uuid(), $1::text, now(), 'authenticated', 'authenticated', now(), now()
     WHERE NOT EXISTS (SELECT 1 FROM auth.users WHERE email = $1::text)`,
    [OPERATOR],
  );
  await named(OPERATOR, "Operador Ñ");
  const token = randomUUID();
  // A day back: outside Administración's 20 in any 24 hours, which tests/auth-e2e/admin.spec.ts fills.
  await sql(
    `INSERT INTO shop_invitations (email, person_name, shop_name, token_hash, created_by, created_at, expires_at)
     SELECT lower($1::text), $2::text, $3::text, $4::text, id, now() - interval '25 hours',
            CASE WHEN $6::boolean THEN now() - interval '1 hour' ELSE now() + interval '13 days' END
     FROM auth.users WHERE email = $5::text`,
    [
      email,
      personName,
      shopName,
      createHash("sha256").update(token).digest("hex"),
      OPERATOR,
      expired,
    ],
  );
  return `/registro/${token}`;
}

// Su taller: the shop's details on a registration page, ending in the new shop.
export async function fillShop(page: Page, shopName: string) {
  await page.getByLabel("Nombre del taller").fill(shopName);
  await page.getByLabel("Provincia").selectOption({ label: "San José" });
  await page.getByLabel("Cantón").selectOption({ label: "Escazú" });
  await page.getByLabel(/Teléfono del taller/).fill("2222-3333");
  await page.getByRole("button", { name: /^Abrir / }).click();
  await expect(page).toHaveURL(/\/app\?creado=|\/app$/, { timeout: 15_000 });
}

// A shop for a person already signed in with a name: their invitation's page, then Su taller.
export async function openShop(page: Page, email: string, shopName: string) {
  await page.goto(await shopInvitationLink(email, shopName));
  await fillShop(page, shopName);
}

// A new person opens a shop from their invitation: the code to its address, Sus datos, Su taller.
export async function registerShop(
  page: Page,
  email: string,
  name: string,
  shopName: string,
) {
  const seen = (await codes(email)).length;
  await page.goto(await shopInvitationLink(email, shopName, name));
  await page.getByRole("button", { name: "Enviarme un código" }).click();
  await page.getByLabel("Código").fill(await latestCode(email, seen));
  await sendCode(page, /\/registro\//);
  await page.locator('input[name="name"]').fill(name);
  await page.getByRole("button", { name: "Seguir" }).click();
  await fillShop(page, shopName);
}

// A returning person: the code only, landing in /app.
export async function signIn(page: Page, email: string) {
  const seen = (await codes(email)).length;
  await page.goto("/entrar");
  await page.getByLabel("Correo").fill(email);
  await page.getByRole("button", { name: "Enviarme un código" }).click();
  await page.getByLabel("Código").fill(await latestCode(email, seen));
  await sendCode(page, /\/app/);
}

// The link's invitation, annulled as Administración would.
export async function revokeShopInvitation(link: string) {
  const token = link.split("/").pop()!;
  await sql(
    `UPDATE shop_invitations SET revoked_at = now(), revoked_by = created_by
     WHERE token_hash = $1`,
    [createHash("sha256").update(token).digest("hex")],
  );
}
