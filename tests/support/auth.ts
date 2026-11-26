import { expect, type Page } from "@playwright/test";

// Signing up against the local stack: Mailpit gives the codes.

async function latestCode(to: string): Promise<string> {
  for (let i = 0; i < 40; i++) {
    const r = await fetch(
      `${process.env.MAILPIT_URL}/api/v1/search?query=${encodeURIComponent(`to:"${to}"`)}`,
    );
    const { messages = [] } = (await r.json()) as {
      messages?: { Subject: string }[];
    };
    const code = messages[0]?.Subject.match(/\b(\d{6})\b/)?.[1];
    if (code) return code;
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
