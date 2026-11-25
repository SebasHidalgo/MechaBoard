import { expect, test, type Page } from "@playwright/test";

// Email code → name → create the shop → /app, then sign out and back in, against the local stack.
// The code comes from Mailpit, the stack's mail catcher. Sample data only.

const mailpit = process.env.MAILPIT_URL!;
const shots = process.env.AUTH_SHOTS;

async function latestCode(to: string): Promise<string> {
  for (let i = 0; i < 40; i++) {
    const r = await fetch(
      `${mailpit}/api/v1/search?query=${encodeURIComponent(`to:"${to}"`)}`,
    );
    const { messages = [] } = (await r.json()) as {
      messages?: { Subject: string; Created: string }[];
    };
    const code = messages[0]?.Subject.match(/\b(\d{6})\b/)?.[1];
    if (code) return code;
    await new Promise((s) => setTimeout(s, 500));
  }
  throw new Error("No code email arrived in Mailpit");
}

async function shot(page: Page, name: string) {
  if (shots)
    await page.screenshot({ path: `${shots}/${name}.png`, fullPage: true });
}

// One code request per sign-in: Auth refuses a second request for the same address within
// its frequency window (1 s locally, 60 s hosted).
async function signInWithCode(
  page: Page,
  email: string,
  tryWrongFirst = false,
) {
  await page.goto("/entrar");
  await shot(page, "1-entrar");
  await page.getByLabel("Correo").fill(email);
  await page.getByRole("button", { name: "Enviarme un código" }).click();
  await expect(page.getByRole("status")).toContainText("código de 6 dígitos");
  await shot(page, "2-codigo");
  if (tryWrongFirst) {
    // A wrong code is refused with a calm message, and the right one still works after it.
    await page.getByLabel("Código").fill("000000");
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
    await expect(page.getByText("no es correcto o ya venció")).toBeVisible();
  }
  await page.getByLabel("Código").fill(await latestCode(email));
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
}

test("a new person signs in with a code, names the shop and lands in /app", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const email = `nandu+${Date.now()}@llave.test`;
  // No console errors and no hydration mismatch along the whole flow. Screenshots are excluded:
  // Playwright hides the caret with an inline style, which React reports as a mismatch.
  const problems: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") problems.push(m.text().slice(0, 200));
  });
  page.on("pageerror", (e) => problems.push(e.message.slice(0, 200)));

  await signInWithCode(page, email, true);
  await expect(page).toHaveURL(/\/entrar\/nombre/);
  await page.getByLabel("Su nombre").fill("Ñandú Muñoz");
  await page.getByRole("button", { name: "Seguir" }).click();

  await expect(page).toHaveURL(/\/crear-taller$/);
  // Everything valid but the phone: its error shows, the page stays, and what was typed stays.
  const phone = page.getByLabel(/Teléfono del taller/);
  const phoneError = page.getByText(
    "Escriba los 8 dígitos del teléfono del taller.",
  );
  await page.getByLabel("Nombre del taller").fill("Taller Ñ E2E");
  await page.getByLabel("Cantón").fill("Desamparados");
  await phone.fill("123");
  await page.getByRole("button", { name: "Crear taller" }).click();
  await expect(phoneError).toBeVisible();
  await expect(page).toHaveURL(/\/crear-taller$/);
  await expect(page.getByLabel("Nombre del taller")).toHaveValue(
    "Taller Ñ E2E",
  );
  await phone.fill("");
  await expect(phoneError).toBeHidden();
  await phone.fill("2222-3333");
  await shot(page, "3-crear-taller");
  await page.getByRole("button", { name: "Crear taller" }).click();

  await expect(page).toHaveURL(/\/app$/);
  await expect(
    page.getByRole("heading", { name: "Taller Ñ E2E" }),
  ).toBeVisible();
  await expect(page.getByText("Dueño", { exact: true })).toBeVisible();
  await shot(page, "4-app");

  // Signed out, /app sends back to sign-in; signing in again goes straight to the shop.
  await page.getByRole("button", { name: "Salir" }).click();
  await expect(page).toHaveURL(/\/entrar$/);
  await page.goto("/app");
  await expect(page).toHaveURL(/\/entrar\?next=%2Fapp/);
  await signInWithCode(page, email);
  await expect(page).toHaveURL(/\/app$/);
  await expect(
    page.getByRole("heading", { name: "Taller Ñ E2E" }),
  ).toBeVisible();
  if (!shots) expect(problems).toEqual([]);
});

test("an outside redirect after sign-in is ignored", async ({ page }) => {
  test.setTimeout(60_000);
  const email = `nandu+${Date.now()}x@llave.test`;
  await page.goto("/entrar?next=//evil.example/app");
  await page.getByLabel("Correo").fill(email);
  await page.getByRole("button", { name: "Enviarme un código" }).click();
  await page.getByLabel("Código").fill(await latestCode(email));
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page).toHaveURL(
    /127\.0\.0\.1:3200\/entrar\/nombre\?next=%2Fapp$/,
  );
});
