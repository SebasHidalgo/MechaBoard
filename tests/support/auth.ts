import { createHash, createHmac, randomUUID } from "node:crypto";
import { expect, type BrowserContext, type Page } from "@playwright/test";
import pg from "pg";
import { addAccount } from "../../tools/local/accounts.mjs";
import { chooseEither } from "./select";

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

// The newest code once more than `seen` emails reached the address: counted before the request, or an earlier code is read.
export async function latestCode(to: string, seen: number): Promise<string> {
  for (let i = 0; i < 200; i++) {
    const all = await codes(to);
    if (all.length > seen && all[0]) return all[0];
    await new Promise((s) => setTimeout(s, 100));
  }
  throw new Error("No code email arrived in Mailpit");
}

// The address's minute between codes, over in the database (hashed as the e2e server does, src/server/ip.ts), and Auth's own second with it (supabase/config.jsonc, `max_frequency`): a code asked sooner never goes out.
export async function freshMinute(email: string) {
  const hash = createHmac("sha256", "e2e-salt")
    .update(`email:${email.trim().toLowerCase()}`)
    .digest("hex");
  await sql(
    "UPDATE code_requests SET created_at = created_at - interval '61 seconds' WHERE email_hash = $1 AND created_at > now() - interval '61 seconds'",
    [hash],
  );
  await sql(
    `UPDATE auth.users SET recovery_sent_at = recovery_sent_at - interval '61 seconds',
                           confirmation_sent_at = confirmation_sent_at - interval '61 seconds'
     WHERE email = $1`,
    [email.trim().toLowerCase()],
  );
}

// The last code left over a minute ago, in the cookie (the page's countdown) and in the database (the server's minute).
export async function ageCode(context: BrowserContext) {
  const cookie = (await context.cookies()).find(
    (c) => c.name === "mechaboard_code",
  )!;
  const held = JSON.parse(Buffer.from(cookie.value, "base64url").toString());
  await freshMinute(held.email);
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

// An account as Auth's own sign-up writes it: plain /entrar makes none (docs/tenancy.md, "Sign-in codes").
export async function createAccount(email: string) {
  const db = new pg.Client({ connectionString: process.env.DIRECT_URL });
  await db.connect();
  try {
    await addAccount(db, email);
  } finally {
    await db.end();
  }
}

// A new person: from a team link, the code makes the account, then the name step; elsewhere, a named account first.
export async function signUp(
  page: Page,
  email: string,
  name: string,
  from = "/entrar",
) {
  const invited = from.startsWith("/invitacion/");
  if (!invited) {
    await createAccount(email);
    await named(email, name);
  }
  await freshMinute(email);
  const seen = (await codes(email)).length;
  await page.goto(from);
  await page.getByLabel("Correo").fill(email);
  await page.getByRole("button", { name: "Enviarme un código" }).click();
  await page.getByLabel("Código").fill(await latestCode(email, seen));
  if (invited) {
    await sendCode(page, /\/entrar\/nombre/);
    await page.locator('input[name="name"]').fill(name);
    await page.getByRole("button", { name: "Seguir" }).click();
    return;
  }
  await sendCode(page, /\/sin-taller/);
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
    `INSERT INTO shop_invitations (email, kind, person_name, shop_name, token_hash, created_by, created_at, expires_at)
     SELECT lower($1::text), k.kind, CASE WHEN k.kind = 'new_person' THEN $2::text END, $3::text, $4::text, u.id,
            now() - interval '25 hours',
            CASE WHEN $6::boolean THEN now() - interval '1 hour' ELSE now() + interval '13 days' END
     FROM auth.users u,
          (SELECT (CASE WHEN EXISTS (SELECT 1 FROM auth.users a JOIN profiles p ON p.id = a.id
                                     WHERE lower(a.email) = lower($1::text))
                   THEN 'existing_account' ELSE 'new_person' END)::shop_invitation_kind AS kind) k
     WHERE u.email = $5::text`,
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

/** The bar's name of the shop the person is in. */
export const inShop = (page: Page, name: string) =>
  page.getByRole("banner").getByText(name, { exact: true }).first();

// Su taller: the shop's details on a registration page, ending in the new shop.
export async function fillShop(page: Page, shopName: string) {
  await page.getByLabel("Nombre del taller").fill(shopName);
  await chooseEither(page, "Provincia", "province", "San José");
  // Before the scripts the page brings the province's cantons (F2-H).
  const reload = page.getByRole("button", { name: "Ver cantones" });
  if (await reload.isVisible()) {
    await reload.click();
    await expect(page).toHaveURL(/[?&]recarga=/);
  }
  await chooseEither(page, "Cantón", "canton", "Escazú");
  await page.getByLabel(/Teléfono del taller/).fill("2222-3333");
  await page.getByRole("button", { name: /^Abrir / }).click();
  // The new shop opens on the app page the person was going to, or the app itself.
  await expect(page).toHaveURL(/\/app(\/[^?#]*)?(\?.*creado=|$)/, {
    timeout: 15_000,
  });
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
  await freshMinute(email);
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
  await freshMinute(email);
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
