import { expect, type Page } from "@playwright/test";

// Signing up against the local stack: Mailpit gives the codes.

async function codes(to: string): Promise<string[]> {
  const r = await fetch(
    `${process.env.MAILPIT_URL}/api/v1/search?query=${encodeURIComponent(`to:"${to}"`)}`,
  );
  const { messages = [] } = (await r.json()) as {
    messages?: { Subject: string }[];
  };
  return messages.map((m) => m.Subject.match(/\b(\d{6})\b/)?.[1] ?? "");
}

// The newest code once more than `seen` emails reached the address.
async function latestCode(to: string, seen = 0): Promise<string> {
  for (let i = 0; i < 40; i++) {
    const all = await codes(to);
    if (all.length > seen && all[0]) return all[0];
    await new Promise((s) => setTimeout(s, 500));
  }
  throw new Error("No code email arrived in Mailpit");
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
  await page
    .waitForURL(/\/entrar\/nombre/, { timeout: 3000 })
    .catch(() =>
      page.getByRole("button", { name: "Entrar", exact: true }).click(),
    );
  await expect(page).toHaveURL(/\/entrar\/nombre/);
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
  await page
    .waitForURL(/\/app/, { timeout: 3000 })
    .catch(() =>
      page.getByRole("button", { name: "Entrar", exact: true }).click(),
    );
  await expect(page).toHaveURL(/\/app/);
}
