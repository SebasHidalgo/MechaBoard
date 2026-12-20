import type { Browser, Page } from "@playwright/test";
import { choose, sent } from "../support/select";
import { toast } from "../support/toasts";
import pg from "pg";
import { brand } from "../../src/lib/brand";
import {
  ageCode,
  codes,
  createAccount,
  fillShop,
  freshMinute,
  named,
  registerShop,
  shopInvitationLink,
} from "../support/auth";
import { expect, test } from "../support/test";

// Against the local stack; codes come from Mailpit, its mail catcher. Sample data only.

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

// Each screen at 390 and 1440 px.
async function shot(page: Page, name: string) {
  if (!shots) return;
  await page.screenshot({
    path: `${shots}/${name}-390.png`,
    fullPage: true,
    animations: "disabled",
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.screenshot({
    path: `${shots}/${name}-1440.png`,
    fullPage: true,
    animations: "disabled",
  });
  await page.setViewportSize({ width: 390, height: 844 });
}

// Su taller's fields only: the test taps «Abrir» itself.
async function typeShop(page: Page, name: string, phone: string) {
  await page.getByLabel("Nombre del taller").fill(name);
  await choose(page, "Provincia", "San José");
  await choose(page, "Cantón", "Desamparados");
  await page.getByLabel(/Teléfono del taller/).fill(phone);
}

// One code request per sign-in: the database refuses another for the address within a minute (freshMinute backdates it).
async function signInWithCode(
  page: Page,
  email: string,
  tryWrongFirst = false,
) {
  await page.goto("/entrar");
  await shot(page, "1-entrar");
  await page.getByLabel("Correo").fill(email);
  await page.getByRole("button", { name: "Enviarme un código" }).click();
  await expect(page.getByText(/código de 6 dígitos/)).toBeVisible();
  // "Otro código" waits out its countdown.
  await expect(
    page.getByRole("button", { name: /Otro código \(\d:\d\d\)/ }),
  ).toBeDisabled();
  if (tryWrongFirst) {
    // Half a code: the board's tag shows the stamped digits; nothing is sent yet.
    await page.getByLabel("Código").fill("482");
    await shot(page, "2-codigo");
    // The sixth digit sends it: a wrong code is refused calmly, and the right one still works.
    await page.getByLabel("Código").fill("000000");
    await expect(page.locator("#code-error")).toHaveText(
      "Ese código no es correcto. Revíselo o pida otro.",
    );
  }
  await page.getByLabel("Código").fill(await latestCode(email));
}

test("a new person signs in with a code, names the shop and lands in /app", async ({
  page,
}) => {
  const email = `nandu+${Date.now()}@mechaboard.test`;
  // Unchecked when shooting: Playwright hides the caret inline, which React reports as a mismatch.
  const problems: string[] = [];
  // WebKit logs a same-site fetch that a navigation cancels (a prefetch, live updates' token, or a live update's own POST to the board); only this exact origin is ignored.
  const cancelledHere = (text: string) => {
    const url = text.match(/(\S+) due to access control/)?.[1];
    if (!url) return false;
    const here = new URL(page.url());
    const [, scheme, where] = url.match(/^(?:(https?:))?\/*(.*)$/) ?? [];
    if (scheme && scheme !== here.protocol) return false;
    if (!where.startsWith(`${here.host}/`)) return false;
    const path = where.slice(here.host.length);
    return (
      path.includes("_rsc=") ||
      path.endsWith("/auth/en-vivo") ||
      path === "/app"
    );
  };
  // Another device cannot reach the stack's Realtime at 127.0.0.1 (playwright.auth.config.ts): only that socket's failure is ignored.
  const realtime = `WebSocket connection to '${process.env.NEXT_PUBLIC_SUPABASE_URL!.replace(/^http/, "ws")}/realtime/v1/websocket?`;
  const unreachable = (text: string) =>
    test.info().project.name === "other-device" &&
    text.startsWith(realtime) &&
    text.endsWith("net::ERR_NAME_NOT_RESOLVED");
  page.on("console", (m) => {
    const text = m.text();
    if (m.type() === "error" && !cancelledHere(text) && !unreachable(text))
      problems.push(text.slice(0, 200));
  });
  page.on("pageerror", (e) => {
    if (!cancelledHere(e.message)) problems.push(e.message.slice(0, 200));
  });

  // Administración's invitation, found by the address the code verified (amendment 4).
  await shopInvitationLink(email, "Taller Ñ E2E", "Ñandú Muñoz");
  // The account its link made, still without a name: plain /entrar makes none.
  await createAccount(email);
  await signInWithCode(page, email, true);
  await expect(page).toHaveURL(/\/sin-taller$/);
  await page.getByRole("link", { name: "Continuar" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Sus datos" }),
  ).toBeVisible();
  await page.locator('input[name="name"]').fill("Ñandú Muñoz");
  await shot(page, "3-nombre");
  await page.getByRole("button", { name: "Seguir" }).click();

  await expect(
    page.getByRole("heading", { level: 1, name: `Su taller en ${brand.name}` }),
  ).toBeVisible();
  await expect(page).toHaveURL(/\/registro$/);
  // Everything valid but the phone: its error shows, the page stays, and what was typed stays.
  const phone = page.getByLabel(/Teléfono del taller/);
  const phoneError = page.getByText(
    "Escriba los 8 dígitos del teléfono del taller.",
  );
  const open = page.getByRole("button", { name: /^Abrir / });
  await typeShop(page, "Taller Ñ E2E", "123");
  await open.click();
  await expect(phoneError).toBeVisible();
  await expect(page).toHaveURL(/\/registro$/);
  await expect(page.getByLabel("Nombre del taller")).toHaveValue(
    "Taller Ñ E2E",
  );
  await expect(sent(page, "canton")).toHaveValue("103");
  await phone.fill("");
  await expect(phoneError).toBeHidden();
  await phone.fill("2222-3333");
  await shot(page, "4-su-taller");
  await open.click();

  await expect(page).toHaveURL(/\/app$/);
  await expect(
    page.getByRole("heading", { name: "Taller Ñ E2E" }),
  ).toBeVisible();
  // The account menu's panel names the role too, so the sidebar's.
  await expect(
    page.getByRole("complementary").getByText("Dueño", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("complementary").getByText("Desamparados, San José"),
  ).toBeVisible();
  // A one-time confirmation that the shop was created.
  await expect(page.getByText("«Taller Ñ E2E» quedó creado")).toBeVisible();
  await shot(page, "5-app");
  // Once: gone on its own, then away and back through the app's own links, it does not show again.
  await expect(page.getByText(/quedó creado/)).toHaveCount(0, {
    timeout: 15_000,
  });
  await page.getByRole("link", { name: "Ajustes" }).first().click();
  await expect(page).toHaveURL(/\/app\/ajustes$/);
  await page.getByRole("link", { name: "Inicio" }).first().click();
  await expect(page).toHaveURL(/\/app$/);
  await expect(
    page.getByRole("heading", { name: "Taller Ñ E2E" }),
  ).toBeVisible();
  await expect(page.getByText(/quedó creado/)).toHaveCount(0);

  // A second shop from another invitation (R10); the header then switches between them.
  const menu = page.getByLabel("Su cuenta: Ñandú Muñoz");
  const second = await shopInvitationLink(email, "Taller Ñ Dos");
  await page.goto(second);
  await expect(
    page.getByRole("heading", { level: 1, name: "Su otro taller" }),
  ).toBeVisible();
  // A refused attempt with the same name as the existing shop: back in /app, no "created" note.
  await typeShop(page, "Taller Ñ E2E", "123");
  await open.click();
  await expect(phoneError).toBeVisible();
  await page.goto("/app");
  await expect(
    page.getByRole("heading", { name: "Taller Ñ E2E" }),
  ).toBeVisible();
  await expect(page.getByText(/quedó creado/)).toHaveCount(0);
  await page.goto(second);
  await fillShop(page, "Taller Ñ Dos");
  await expect(
    page.getByRole("heading", { name: "Taller Ñ Dos" }),
  ).toBeVisible();
  await page.getByRole("button", { name: /Cambiar de taller/ }).click();
  await shot(page, "6-cambiar-taller");
  await page.getByRole("button", { name: /Taller Ñ E2E/ }).click();
  await expect(
    page.getByRole("heading", { name: "Taller Ñ E2E" }),
  ).toBeVisible();

  // Signed out, /app sends back to sign-in; signing in again asks which shop.
  await menu.click();
  await shot(page, "7-menu");
  await page.getByRole("button", { name: "Cerrar sesión" }).click();
  await expect(page).toHaveURL(/\/entrar$/);
  await page.goto("/app");
  await expect(page).toHaveURL(/\/entrar\?next=%2Fapp/);
  await freshMinute(email);
  await signInWithCode(page, email);
  // Loaded, not just reached: the chooser's board and list are one stylesheet apart.
  await page.waitForURL(/\/elegir-taller$/);
  await shot(page, "8-elegir-taller");
  await page.getByRole("button", { name: /Taller Ñ Dos/ }).click();
  await expect(page).toHaveURL(/\/app$/);
  await expect(
    page.getByRole("heading", { name: "Taller Ñ Dos" }),
  ).toBeVisible();
  if (!shots) expect(problems).toEqual([]);
});

test("an outside redirect after sign-in is ignored", async ({ page }) => {
  test.setTimeout(60_000);
  const email = `nandu+${Date.now()}x@mechaboard.test`;
  await createAccount(email);
  await named(email, "Ñandú Afuera");
  await page.goto("/entrar?next=//evil.example/app");
  await page.getByLabel("Correo").fill(email);
  await page.getByRole("button", { name: "Enviarme un código" }).click();
  // The sixth digit sends the code on its own.
  await page.getByLabel("Código").fill(await latestCode(email));
  await expect(page).toHaveURL(/^http:\/\/[^/]+\/sin-taller$/);
});

// A team link from a new owner's shop: since R2, the only way to the name step.
async function teamLink(browser: Browser) {
  const owner = await (await browser.newContext()).newPage();
  await registerShop(
    owner,
    `dueno-nombre+${Date.now()}@mechaboard.test`,
    "Dueño Nombre",
    "Taller Ñ Nombre",
  );
  await owner.goto("/app/ajustes/equipo");
  await owner.getByRole("radio", { name: "Por enlace" }).click();
  await choose(owner, "Rol de la persona invitada", "Mecánico");
  await owner.getByRole("button", { name: "Crear enlace" }).click();
  const link = new URL(
    await owner.getByLabel("Enlace de invitación").inputValue(),
  ).pathname;
  await owner.context().close();
  return link;
}

// A slow phone: the name step arrives before its scripts.
async function toNameStep(page: Page, browser: Browser, email: string) {
  const link = await teamLink(browser);
  await page.goto(link);
  await page.getByLabel("Correo").fill(email);
  await page.getByRole("button", { name: "Enviarme un código" }).click();
  await page.getByLabel("Código").fill(await latestCode(email));
  await expect(page).toHaveURL(/\/entrar\/nombre/);
  return link;
}
async function savedProfile(email: string) {
  const db = new pg.Client({ connectionString: process.env.DIRECT_URL });
  await db.connect();
  const { rows } = await db.query(
    "SELECT p.name, p.role_form::text FROM profiles p JOIN auth.users u ON u.id = p.id WHERE u.email = $1",
    [email],
  );
  await db.end();
  return rows;
}
// The scripts only: the stylesheets live there too, and the page must render.
const chunks = "**/_next/static/chunks/**/*.js";

test("the name step sends a tap that comes before the page's scripts", async ({
  page,
  browser,
}) => {
  const email = `lenta+${Date.now()}@mechaboard.test`;
  const link = await toNameStep(page, browser, email);
  await page.route(chunks, (r) => r.abort());
  await page.reload();
  await page.getByLabel("Nombre y apellido").fill("Lenta Ñandú");
  await page.getByText("Dueña · Mecánica").click();
  await page.getByRole("button", { name: "Seguir" }).click();
  await expect(page).toHaveURL((u) => u.pathname === link);
  expect(await savedProfile(email)).toEqual([
    { name: "Lenta Ñandú", role_form: "feminine" },
  ]);
});

test("the name step keeps what was typed before the scripts arrived", async ({
  page,
  browser,
}) => {
  const email = `tarde+${Date.now()}@mechaboard.test`;
  const link = await toNameStep(page, browser, email);
  // A refused name stays with its reason; while the answer is on its way, the field is locked.
  let reply = () => {};
  const saving = new Promise<void>((r) => (reply = r));
  await page.route("**/entrar/nombre**", async (route) => {
    if (route.request().method() === "POST") await saving;
    await route.continue();
  });
  await page.getByLabel("Nombre y apellido").fill(" Ñ");
  // Kept as a draft first: the reload below brings it back under what is typed anew.
  await page.waitForFunction(() =>
    Object.values(sessionStorage).some((v) => v.includes(" Ñ")),
  );
  await page.getByRole("button", { name: "Seguir" }).click();
  await expect(page.getByLabel("Nombre y apellido")).toBeDisabled();
  await expect(page.getByRole("radio").first()).toBeDisabled();
  await expect(page.getByRole("button", { name: "Seguir" })).toBeDisabled();
  reply();
  await expect(
    page.getByText("Escriba su nombre, por lo menos 2 letras."),
  ).toBeVisible();
  await expect(page.getByLabel("Nombre y apellido")).toHaveValue(" Ñ");
  await page.unroute("**/entrar/nombre**");
  // Scripts held while the person types and chooses; React takes over; then the tap comes.
  let release = () => {};
  const held = new Promise<void>((r) => (release = r));
  await page.route(chunks, async (r) => {
    await held;
    await r.continue();
  });
  await page.reload({ waitUntil: "commit" });
  await page.getByLabel("Nombre y apellido").fill("Tarde Ñandú");
  await page.getByText("Dueña · Mecánica").click();
  release();
  await page.waitForFunction(() =>
    Object.keys(document.getElementById("name") ?? {}).some((k) =>
      k.startsWith("__reactProps"),
    ),
  );
  await page.getByRole("button", { name: "Seguir" }).click();
  await expect(page).toHaveURL((u) => u.pathname === link);
  expect(await savedProfile(email)).toEqual([
    { name: "Tarde Ñandú", role_form: "feminine" },
  ]);
});

// Mailpit shows the code email as the hosted project sends it: no raw %placeholder% left.
test(
  "the code email arrives filled, with where to write instead of replying",
  { tag: "@copy" },
  async ({ page }) => {
    const to = `correo+${Date.now()}@mechaboard.test`;
    await createAccount(to);
    await named(to, "Correo Ñandú");
    await page.goto("/entrar");
    await page.getByLabel("Correo").fill(to);
    await page.getByRole("button", { name: "Enviarme un código" }).click();
    await expect(page.getByLabel("Código")).toBeVisible();
    const mailpit = process.env.MAILPIT_URL;
    let html = "";
    await expect
      .poll(async () => {
        const found = await fetch(
          `${mailpit}/api/v1/search?query=${encodeURIComponent(`to:"${to}"`)}`,
        ).then((r) => r.json() as Promise<{ messages?: { ID: string }[] }>);
        const id = found.messages?.[0]?.ID;
        if (!id) return "";
        html = await fetch(`${mailpit}/api/v1/message/${id}`)
          .then((r) => r.json() as Promise<{ HTML: string }>)
          .then((m) => m.HTML);
        return html;
      })
      .not.toBe("");
    expect(html).not.toMatch(/%[a-z-]+%/);
    expect(html).toContain("MechaBoard");
    expect(html).toContain("No responda a este correo.");
  },
);

test("a used code's warning stays until «Otro código» answers in its place", async ({
  page,
  context,
}) => {
  test.setTimeout(90_000);
  await page.clock.install();
  await page.goto("/entrar");
  await page
    .getByLabel("Correo")
    .fill(`reemplazo+${Date.now()}@mechaboard.test`);
  await page.getByRole("button", { name: "Enviarme un código" }).click();
  await expect(page).toHaveURL(/\/entrar\/codigo/);
  await page.goto("/entrar/codigo?codigo=usado");
  const used = toast(page, "alert", "Ese código ya se usó.", "warning");
  await expect(used).toBeVisible();
  // While «Otro código» counts down, the toast does not send the person to it.
  await expect(used).not.toContainText("Otro código");
  await page.clock.runFor(61_000);
  await ageCode(context);
  await expect(used).toBeVisible();
  await page.getByRole("button", { name: /^Otro código$/ }).click();
  await expect(
    toast(
      page,
      "status",
      "Si su correo está registrado, le mandamos otro código.",
    ),
  ).toBeVisible();
  await expect(used).toHaveCount(0);
});

test("a later answer that is only the field's problem takes the step's earlier toast away", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.goto("/entrar");
  await page
    .getByLabel("Correo")
    .fill(`campo-despues+${Date.now()}@mechaboard.test`);
  await page.getByRole("button", { name: "Enviarme un código" }).click();
  await expect(page).toHaveURL(/\/entrar\/codigo/);
  await page.goto("/entrar/codigo?codigo=usado");
  const used = toast(page, "alert", "Ese código ya se usó.", "warning");
  await expect(used).toBeVisible();
  // A wrong code, sent by its sixth digit once the field runs: answered at the field, the warning gone.
  await expect(page.locator("#code + div span")).toHaveCount(6);
  await page.getByLabel("Código").fill("000000");
  await expect(page.getByText("Ese código no es correcto")).toBeVisible();
  await expect(used).toHaveCount(0);
});

// Neutral sign-in (docs/tenancy.md, "Sign-in codes"): the same page for every address; the rest happens after it.
async function accounts(email: string) {
  const db = new pg.Client({ connectionString: process.env.DIRECT_URL });
  await db.connect();
  const { rows } = await db.query<{ n: number }>(
    "SELECT count(*)::int AS n FROM auth.users WHERE email = lower($1)",
    [email],
  );
  await db.end();
  return rows[0].n;
}
async function askCode(page: Page, email: string) {
  await page.goto("/entrar");
  await page.getByLabel("Correo").fill(email);
  await page.getByRole("button", { name: "Enviarme un código" }).click();
}
const neutral = `Si su correo está registrado en ${brand.name}, le mandamos un código`;

test("an unknown address reaches the same code page, and nothing is sent or made", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const to = `nadie+${Date.now()}@mechaboard.test`;
  await page.goto("/entrar");
  await expect(
    page.getByText(`${brand.name} funciona por invitación.`),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Quiero ser taller piloto" }),
  ).toHaveAttribute("href", "/#demo");
  await askCode(page, to);
  await expect(page).toHaveURL(/\/entrar\/codigo$/);
  await expect(page.getByText(neutral)).toBeVisible();
  // The check and the send run after the answer: given that time, still nothing.
  await page.waitForTimeout(3000);
  expect(await codes(to)).toEqual([]);
  expect(await accounts(to)).toBe(0);
});

test("a known address gets its code on that same page", async ({ page }) => {
  test.setTimeout(60_000);
  const to = `conocida+${Date.now()}@mechaboard.test`;
  await createAccount(to);
  await named(to, "Conocida Ñandú");
  await askCode(page, to);
  await expect(page).toHaveURL(/\/entrar\/codigo$/);
  await expect(page.getByText(neutral)).toBeVisible();
  await page.getByLabel("Código").fill(await latestCode(to));
  await expect(page).toHaveURL(/\/sin-taller$/, { timeout: 15_000 });
});

// Decision 1 of F1-K's questions.
test("the address's hour full: the code page opens without sending, and says to use the latest code", async ({
  page,
}) => {
  const to = `llena+${Date.now()}@mechaboard.test`;
  await createAccount(to);
  await named(to, "Llena Ñandú");
  for (let sent = 1; sent <= 5; sent++) {
    // The database's minute between two codes for one address, over each time.
    await freshMinute(to);
    await askCode(page, to);
    await expect(page).toHaveURL(/\/entrar\/codigo$/);
    await expect
      .poll(async () => (await codes(to)).length, { timeout: 15_000 })
      .toBe(sent);
    // Auth's own pace locally: one code per address a second.
    await page.waitForTimeout(1100);
  }
  await askCode(page, to);
  await expect(page).toHaveURL(/\/entrar\/codigo\?limite=1$/);
  await expect(
    page.getByText(
      "Ya se pidieron varios códigos para este correo en la última hora. Si está registrado, use el último que le llegó.",
    ),
  ).toBeVisible();
  await page.waitForTimeout(3000);
  expect(await codes(to)).toHaveLength(5);
});
