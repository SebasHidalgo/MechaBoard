import { expect, type BrowserContext, type Page } from "@playwright/test";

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

// Email code, then the name step (skipping the role question), ending wherever `next` leads.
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
  await sendCode(page, /\/entrar\/nombre/);
  await page.locator('input[name="name"]').fill(name);
  await page.getByRole("button", { name: "Seguir" }).click();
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
