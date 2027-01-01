import type { Browser, BrowserContext, Locator, Page } from "@playwright/test";
import pg from "pg";
import {
  codes,
  createAccount,
  fillShop,
  freshMinute,
  latestCode,
  named,
  registerShop,
  signUp,
} from "../support/auth";
import { brand } from "../../src/lib/brand";
import { emailed, emailedLink } from "../support/fake-mail";
import { shots } from "../support/shots";
import { toast } from "../support/toasts";
import { totp } from "../support/totp";
import { expect, test } from "../support/test";
import { stamp } from "../support/unique";

// Administración (R11, amendments 2 and 6): two factors, then invitations to open a shop.
const db = new pg.Pool({ connectionString: process.env.DIRECT_URL });
test.afterAll(() => db.end());
// The day's 20 count every invitation Administración wrote: earlier runs' go first, never one of a test beside this (two minutes at most).
test.beforeAll(() =>
  db.query(
    `DELETE FROM shop_invitations
     WHERE email LIKE '%@mechaboard.test' AND used_at IS NULL
       AND created_at BETWEEN now() - interval '24 hours' AND now() - interval '3 minutes'`,
  ),
);

// Each other browser in a context of its own, closed after the test, pass or fail.
const opened: BrowserContext[] = [];
test.afterEach(async () => {
  await Promise.all(opened.splice(0).map((c) => c.close()));
});
async function newContext(browser: Browser) {
  const context = await browser.newContext();
  opened.push(context);
  return context;
}

const scripts = "**/_next/static/chunks/**/*.js";
const listAdmin = (email: string) =>
  db.query(
    "INSERT INTO platform_admins (profile_id) SELECT id FROM auth.users WHERE email = $1",
    [email],
  );
const factors = async (email: string) =>
  (
    await db.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM auth.mfa_factors f JOIN auth.users u ON u.id = f.user_id WHERE u.email = $1",
      [email],
    )
  ).rows[0].n;
// The platform's log as it stands, its ten newest shops: nobody writes in it meanwhile, and the tests beside this one wait.
async function logHeld(read: (newest: string[]) => Promise<void>) {
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    await client.query("LOCK TABLE admin_events IN SHARE MODE");
    const { rows } = await client.query<{ shop_name: string }>(
      "SELECT shop_name FROM admin_events ORDER BY seq DESC LIMIT 10",
    );
    await read(rows.map((r) => r.shop_name));
  } finally {
    await client.query("ROLLBACK");
    client.release();
  }
}
const secretOn = async (page: Page) =>
  (await page.locator("code").innerText()).replace(/\s/g, "");

// The app's next code, never one Auth already took in this 30-second step.
const used = new Set<string>();
async function codeFor(page: Page, secret: string) {
  let code = totp(secret);
  while (used.has(`${secret}:${code}`)) {
    await page.waitForTimeout(2_000);
    code = totp(secret);
  }
  used.add(`${secret}:${code}`);
  return code;
}

// The sixth digit sends the code; the button only when the scripts came late (as tests/support/auth.ts does).
async function typeCode(
  page: Page,
  code: string,
  button: string,
  sent: Locator,
) {
  // The sign-in code page stays hidden behind it (<Activity>), its own field labelled too.
  await page.getByLabel("Código").filter({ visible: true }).fill(code);
  const done = await sent.waitFor({ timeout: 3_000 }).then(
    () => true,
    () => false,
  );
  if (!done)
    await page
      .getByRole("button", { name: button, exact: true })
      .click({ timeout: 2_000 })
      .catch(() => {});
  await expect(sent).toBeVisible({ timeout: 15_000 });
}

// Without scripts a click only starts the POST: wait for its page before reading it.
async function saved(page: Page, submit: () => Promise<void>) {
  const landed = page.waitForEvent(
    "framenavigated",
    (f) => f === page.mainFrame(),
  );
  await submit();
  await landed;
  await page.waitForLoadState("load");
}

async function scanAndConfirm(page: Page, wrongFirst = false) {
  await expect(
    page.getByRole("heading", { level: 1, name: "Escanee el código" }),
  ).toBeVisible();
  await expect(
    page.getByRole("img", { name: "Código QR para su app autenticadora" }),
  ).toBeVisible();
  const secret = await secretOn(page);
  if (wrongFirst) {
    // A wrong code is refused at its field, and the QR already scanned stays.
    await typeCode(
      page,
      "000000",
      "Confirmar",
      page.getByText("Ese código no es.", { exact: false }),
    );
    expect(await secretOn(page)).toBe(secret);
  }
  await typeCode(
    page,
    await codeFor(page, secret),
    "Confirmar",
    toast(page, "status", "Listo: su app autenticadora quedó configurada."),
  );
  await expect(page).toHaveURL(/\/admin\/seguridad/);
  return secret;
}

test("Administración: a listed admin with two factors invites, resends, annuls, and the log says so", async ({
  page,
  browser,
}) => {
  const admin = `admin+${stamp()}@mechaboard.test`;
  await signUp(page, admin, "Guillermo Ñ");

  // Not listed: the page does not exist.
  await page.goto("/admin");
  await expect(
    page.getByRole("heading", { level: 1, name: "No encontramos esa página" }),
  ).toBeVisible();

  await listAdmin(admin);
  // No app yet: straight to setting one up, with no page between.
  await page.goto("/admin");
  await expect(page).toHaveURL(/\/admin\/seguridad$/);
  await expect(
    page.getByRole("heading", {
      level: 1,
      name: "Configure su segundo factor",
    }),
  ).toBeVisible();
  await shots(page, "admin-seguridad-1");
  // Decision 2 of F1-K's questions: opening the page never enrols; only the button's post does.
  await page.reload();
  expect(await factors(admin)).toBe(0);
  await page.getByRole("button", { name: "Configurar mi app" }).click();
  await shots(page, "admin-seguridad-2-qr");
  const phone = await scanAndConfirm(page, true);

  // Amendment 2: one app is not enough to be safe; the page says to add a backup.
  await expect(page.getByText("Celular", { exact: true })).toBeVisible();
  await expect(page.getByRole("main")).toContainText(
    "Agregue una segunda app de respaldo",
  );
  await shots(page, "admin-seguridad-3-una");
  // The backup app before the scripts: a wrong code keeps the QR already scanned.
  await page.route(scripts, (r) => r.abort());
  await page.reload();
  await page.getByRole("button", { name: "Agregar otra app" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Escanee el código" }),
  ).toBeVisible();
  const backup = await secretOn(page);
  // No code sends itself before them, so the page does not say so (F2-K2).
  await expect(page.getByText(/sexto dígito/)).toBeHidden();
  // Its refusal shows once the scripts run (Next puts it in the page's data); the QR is the same.
  await page.getByLabel("Código").fill("000000");
  await saved(page, () =>
    page.getByRole("button", { name: "Confirmar" }).click(),
  );
  expect(await secretOn(page)).toBe(backup);
  await page.getByLabel("Código").fill(await codeFor(page, backup));
  await page.getByRole("button", { name: "Confirmar" }).click();
  await expect(page).toHaveURL(/\/admin\/seguridad\?aviso=factor-listo$/);
  await page.unroute(scripts);
  await expect(page.getByText("Respaldo", { exact: true })).toBeVisible();
  await expect(page.getByRole("main")).not.toContainText(
    "Agregue una segunda app de respaldo",
  );
  await page.getByRole("link", { name: "Ir a Administración" }).click();

  // Solicitudes: the pilot request becomes an invitation, names filled from it.
  const suffix = stamp();
  const person = `Luis Peña ${suffix}`;
  const shop = `Peña Motores ${suffix}`;
  await db.query(
    `INSERT INTO pilot_requests (name, shop, whatsapp, mechanics, consent_at, privacy_version, ip_hash)
     VALUES ($1, $2, '8812-3456', '3-5', now(), '1.6', repeat('a', 64))`,
    [person, shop],
  );
  await page.goto("/admin");
  await expect(
    page.getByRole("heading", { level: 1, name: "Solicitudes piloto" }),
  ).toBeVisible();
  const request = page.getByRole("listitem").filter({ hasText: person });
  await expect(request).toContainText("WhatsApp 8812-3456 · 3 a 5 mecánicos");
  await expect(request).toContainText("Nueva");
  await shots(page, "admin-solicitudes");
  await request.getByRole("link", { name: "Invitar" }).click();
  await expect(page.getByRole("main")).toContainText(
    `Desde la solicitud de ${person}`,
  );
  await expect(page.getByLabel("Nombre de la persona")).toHaveValue(person);
  await expect(page.getByLabel("Nombre del taller")).toHaveValue(shop);
  await shots(page, "admin-invitar");

  // The typed address, shown large before anything leaves.
  const invitee = `invitado+${suffix}@mechaboard.test`;
  await page.getByLabel("Correo").fill(invitee.toUpperCase());
  await page.getByRole("button", { name: "Revisar y mandar" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "¿La manda a este correo?" }),
  ).toBeVisible();
  await expect(page.getByRole("main")).toContainText(invitee);
  await shots(page, "admin-revisar");
  await page.getByRole("button", { name: "Mandarla" }).click();
  await expect(page).toHaveURL(/\/admin\/invitaciones/);
  await expect(toast(page, "status", "Invitación mandada.")).toBeVisible();
  const first = emailedLink(invitee, "shop_invitation_emailed");
  expect(first).toContain("/registro/");
  // Answer 5: the admin who sent it gets a notice, without the link.
  const notices = emailed(admin, "shop_invitation_notice");
  expect(notices).toHaveLength(1);
  expect(notices[0].link).toBeUndefined();

  const row = page
    .getByRole("list", { name: "Pendientes" })
    .getByRole("listitem")
    .filter({ hasText: shop });
  await expect(row).toContainText(invitee);
  await shots(page, "admin-invitaciones");
  // Opened again in the app: «Invitar» is a new form, and Solicitudes reads the request invited (F2-G3).
  await page
    .getByRole("main")
    .getByRole("link", { name: "Invitar", exact: true })
    .click();
  await expect(page).toHaveURL(/\/admin\/invitar$/);
  await expect(page.getByLabel("Correo")).toHaveValue("");
  await expect(page.getByLabel("Nombre del taller")).toHaveValue("");
  await expect(page.getByLabel("Nombre de la persona")).toHaveValue("");
  const section = (name: string) =>
    page
      .getByRole("link", { name, exact: true })
      .filter({ visible: true })
      .first();
  await section("Solicitudes").click();
  await expect(page).toHaveURL(/\/admin$/);
  await expect(
    page.getByRole("listitem").filter({ hasText: person }),
  ).toContainText("Invitada");
  await section("Invitaciones").click();
  await expect(page).toHaveURL(/\/admin\/invitaciones$/);

  // A resend: a new link; the old one reads replaced.
  await row.getByRole("button", { name: "Reenviar" }).click();
  await page.getByRole("button", { name: "Sí, reenviar" }).click();
  await expect(
    toast(page, "status", `Invitación enviada a ${invitee}.`),
  ).toBeVisible();
  const second = emailedLink(invitee, "shop_invitation_emailed");
  expect(second).not.toBe(first);
  const old = await (await newContext(browser)).newPage();
  await old.goto(new URL(first).pathname);
  await expect(
    old.getByRole("heading", { level: 1, name: "Este enlace ya no sirve" }),
  ).toBeVisible();

  // Annulled: out of Pendientes, into the closed ones, ready to be written again.
  await row.getByRole("button", { name: "Anular" }).click();
  await page.getByRole("button", { name: "Sí, anular" }).click();
  await expect(toast(page, "status", "Invitación anulada.")).toBeVisible();
  const closed = page
    .getByRole("list", { name: "Vencidas o anuladas" })
    .getByRole("listitem")
    .filter({ hasText: shop });
  await expect(closed).toContainText("Anulada el");
  await expect(
    closed.getByRole("link", { name: "Invitar de nuevo" }),
  ).toBeVisible();
  await old.goto(new URL(second).pathname);
  await expect(
    old.getByRole("heading", { level: 1, name: "Esta invitación ya no sirve" }),
  ).toBeVisible();

  await page.goto("/admin");
  await expect(
    page.getByRole("listitem").filter({ hasText: person }),
  ).toContainText("Invitada");
  await expect(
    page
      .getByRole("listitem")
      .filter({ hasText: person })
      .getByRole("link", { name: "Invitar" }),
  ).toHaveCount(0);

  await page.goto("/admin/talleres");
  await expect(
    page.getByRole("heading", { level: 1, name: "Talleres" }),
  ).toBeVisible();
  await shots(page, "admin-talleres");

  // Amendment 6: the log as the database wrote it; the address in full, from the invitation while it exists.
  // Every row: a page holds the platform's newest five, and the tests beside this one write theirs.
  await page.goto("/admin/registro?mostrar=todos");
  const log = page.getByRole("main");
  await expect(log).toContainText(
    "Lo escribe solo la base de datos, y ninguna pantalla ni ningún rol de la aplicación lo puede cambiar ni borrar.",
  );
  await expect(log).toContainText(
    `Guillermo Ñ escribió una invitación a ${invitee} para abrir ${shop}.`,
  );
  await expect(log).toContainText(
    `Guillermo Ñ mandó la invitación a ${invitee} para abrir ${shop}.`,
  );
  await expect(log).toContainText(
    `Guillermo Ñ mandó otra vez la invitación a ${invitee} (${shop}), con un enlace nuevo.`,
  );
  await expect(log).toContainText(
    `Guillermo Ñ anuló la invitación a ${invitee} (${shop}).`,
  );
  await shots(page, "admin-registro");
  // F2-E2, Group 4: the shop's name links to its invitation's row in Invitaciones, which the address marks.
  const named = log.getByRole("link", { name: shop, exact: true });
  await expect(named.first()).toHaveAttribute(
    "href",
    /^\/admin\/invitaciones#invitacion-[0-9a-f-]{36}$/,
  );
  await named.first().click();
  await expect(page.locator("li:target")).toContainText(invitee);
  await page.goto("/admin/registro?mostrar=todos");
  // Once the invitation is deleted (90 days after it closed), only the log's masked address, and that it went.
  await db.query("DELETE FROM shop_invitations WHERE email = $1", [invitee]);
  await page.reload();
  await expect(log).toContainText(
    `Guillermo Ñ anuló la invitación a i•••@mechaboard.test (${shop}).`,
  );
  await expect(log).toContainText(
    "La invitación ya se borró: del correo queda solo esta parte.",
  );
  await expect(log).not.toContainText(invitee);
  await expect(log.getByRole("link", { name: shop, exact: true })).toHaveCount(
    0,
  );
  // A page at a time, as Historial (F2-F): 5 by default, the range and the size above the list.
  await db.query(
    `INSERT INTO admin_events (actor_id, action, shop_name, email_masked)
     SELECT id, 'invitation.created', 'Taller Ñ Página ' || n, 'p•••@mechaboard.test'
     FROM auth.users, generate_series(1, 6) n WHERE email = $1`,
    [admin],
  );
  await logHeld(async (newest) => {
    const lines = log
      .getByRole("listitem")
      .filter({ has: page.locator("time") });
    const shopsOn = async (from: number) => {
      await expect(lines).toHaveCount(5);
      for (const [i, name] of newest.slice(from, from + 5).entries())
        await expect(lines.nth(i)).toContainText(name);
    };
    await page.goto("/admin/registro");
    await expect(log.getByText(/^Mostrando 1–5 de \d+$/)).toBeVisible();
    await expect(
      page.getByRole("combobox", { name: "Registros por página" }),
    ).toBeVisible();
    await shopsOn(0);
    await page
      .getByRole("navigation", { name: "Páginas del registro" })
      .getByRole("link", { name: "Página siguiente" })
      .click();
    await expect(page).toHaveURL(/\/admin\/registro\?pagina=2$/);
    await expect(log.getByText(/^Mostrando 6–10 de \d+$/)).toBeVisible();
    await shopsOn(5);
  });

  // Another browser: after the email code, straight to the app's code, with no page between.
  const other = await (await newContext(browser)).newPage();
  const seen = (await codes(admin)).length;
  await other.goto("/entrar");
  await other.getByLabel("Correo").fill(admin);
  await freshMinute(admin);
  await other.getByRole("button", { name: "Enviarme un código" }).click();
  await typeCode(
    other,
    await latestCode(admin, seen),
    "Entrar",
    other.getByRole("heading", { level: 1, name: "Su código de seguridad" }),
  );
  await expect(other).toHaveURL(/\/admin\/verificar/);
  await expect(
    other.getByRole("link", { name: "Escribir el código" }),
  ).toHaveCount(0);
  await shots(other, "admin-verificar");
  await typeCode(
    other,
    "000000",
    "Entrar a Administración",
    other.getByText("Ese código no es.", { exact: false }),
  );
  await typeCode(
    other,
    await codeFor(other, phone),
    "Entrar a Administración",
    other.getByRole("heading", { level: 1, name: "Solicitudes piloto" }),
  );

  // Never in a shop's area: each of its pages sends the admin to Administración.
  for (const path of ["/app", "/sin-taller", "/crear-taller", "/app/ajustes"]) {
    await other.goto(path);
    await expect(other).toHaveURL(/\/admin$/);
  }

  // The app's account menu, with Administración's entries: no profile page lives there.
  await other.getByLabel("Su cuenta: Guillermo Ñ").click();
  const menu = other.locator("details", { has: other.getByLabel(/Su cuenta/) });
  await expect(menu).toContainText(admin);
  await expect(menu.getByRole("link", { name: "Seguridad" })).toHaveAttribute(
    "href",
    "/admin/seguridad",
  );
  await expect(menu.getByRole("link", { name: "Mi perfil" })).toHaveCount(0);
  await shots(other, "admin-menu");
  // Without scripts the same menu opens, and each entry works (docs/forms.md).
  await other.route(scripts, (r) => r.abort());
  await other.goto("/admin");
  await other.getByLabel(/Su cuenta/).click();
  await menu.getByRole("link", { name: "Seguridad" }).click();
  await expect(other).toHaveURL(/\/admin\/seguridad$/);
  // E3: Seguridad sits in Administración's frame, its menu included.
  await other.getByLabel(/Su cuenta/).click();
  await menu.getByRole("button", { name: "Cerrar sesión" }).click();
  await expect(other).toHaveURL(/\/entrar$/);
});

test("an authenticator app is removed from Seguridad, never the last one", async ({
  page,
}) => {
  const admin = `admin-quitar+${stamp()}@mechaboard.test`;
  await signUp(page, admin, "Guillermo Ñ");
  await listAdmin(admin);
  await page.goto("/admin");
  await page.getByRole("button", { name: "Configurar mi app" }).click();
  await scanAndConfirm(page);
  const apps = page.getByRole("list", { name: "Sus apps autenticadoras" });
  await expect(apps.getByRole("listitem")).toHaveCount(1);
  await expect(apps.getByRole("button", { name: "Quitar" })).toHaveCount(0);
  await page.getByRole("button", { name: "Agregar otra app" }).click();
  await scanAndConfirm(page);
  await expect(apps.getByRole("button", { name: "Quitar" })).toHaveCount(2);

  // Two tabs left open with both apps, while the first removes one.
  const row = (p: Page, name: string) =>
    p
      .getByRole("list", { name: "Sus apps autenticadoras" })
      .getByRole("listitem")
      .filter({ hasText: name });
  const [gone, last] = [
    await page.context().newPage(),
    await page.context().newPage(),
  ];
  for (const tab of [gone, last]) await tab.goto("/admin/seguridad");
  await row(page, "Respaldo").getByRole("button", { name: "Quitar" }).click();
  await expect(page.getByRole("dialog")).toContainText("Le queda la otra app.");
  await page.getByRole("button", { name: "Sí, quitarla" }).click();
  await expect(toast(page, "status", "App quitada.")).toBeVisible();
  await expect(apps.getByRole("listitem")).toHaveCount(1);
  await expect(apps.getByRole("button", { name: "Quitar" })).toHaveCount(0);
  expect(await factors(admin)).toBe(1);

  // The server refuses the app already gone, and the last one; each tab catches up.
  for (const [tab, name, said, tone] of [
    [gone, "Respaldo", "Esa app ya no está en su cuenta.", "info"],
    [last, "Celular", "Es su única app", "warning"],
  ] as const) {
    // The tab in front, as a person would have it: a hidden tab never ends the sheet's closing animation.
    await tab.bringToFront();
    await row(tab, name).getByRole("button", { name: "Quitar" }).click();
    await tab.getByRole("button", { name: "Sí, quitarla" }).click();
    await expect(
      toast(tab, tone === "info" ? "status" : "alert", said, tone),
    ).toBeVisible();
    await expect(tab.getByRole("dialog")).toHaveCount(0);
    await expect(row(tab, "Respaldo")).toHaveCount(0);
    await expect(tab.getByRole("button", { name: "Quitar" })).toHaveCount(0);
    await tab.close();
  }
  expect(await factors(admin)).toBe(1);
});

test("an invitation whose email does not go out says so, and can be retried", async ({
  page,
}) => {
  const admin = `admin-fallo+${stamp()}@mechaboard.test`;
  await signUp(page, admin, "Guillermo Ñ");
  await listAdmin(admin);
  await page.goto("/admin");
  await page.getByRole("button", { name: "Configurar mi app" }).click();
  await scanAndConfirm(page);
  await page.goto("/admin/invitar");
  const shop = `Taller Sin Correo ${stamp()}`;
  await page.getByLabel("Nombre de la persona").fill("Ana Muñoz");
  await page.getByLabel("Nombre del taller").fill(shop);
  const address = `no-llega+${stamp()}@mechaboard.test`;
  await page.getByLabel("Correo").fill(address);
  await page.getByRole("button", { name: "Revisar y mandar" }).click();
  await page.getByRole("button", { name: "Mandarla" }).click();
  await expect(page).toHaveURL(/\/admin\/invitaciones/);
  await expect(
    toast(
      page,
      "alert",
      "La invitación quedó creada, pero el correo no salió. Puede reintentar desde la lista.",
    ),
  ).toBeVisible();
  const row = page
    .getByRole("list", { name: "Pendientes" })
    .getByRole("listitem")
    .filter({ hasText: shop });
  await expect(row).toContainText("No se pudo enviar");
  await expect(row.getByRole("button", { name: "Reintentar" })).toBeVisible();

  // A second open invitation to the same address: the server refuses it, and the database would too.
  await page.goto("/admin/invitar");
  await page.getByLabel("Nombre de la persona").fill("Ana Muñoz");
  await page.getByLabel("Nombre del taller").fill(shop);
  await page.getByLabel("Correo").fill(address);
  await page.getByRole("button", { name: "Revisar y mandar" }).click();
  await page.getByRole("button", { name: "Mandarla" }).click();
  await expect(
    toast(
      page,
      "alert",
      "Ese correo ya tiene una invitación abierta. Reenvíela o anúlela en Invitaciones.",
    ),
  ).toBeVisible();

  // Two tabs: «Mandarla» sends the invitation its own page shows, or nothing.
  const review = async (tab: Page, to: string) => {
    await tab.goto("/admin/invitar");
    await tab.getByLabel("Nombre de la persona").fill("Ana Muñoz");
    await tab.getByLabel("Nombre del taller").fill(`Taller Dos Pestañas ${to}`);
    await tab.getByLabel("Correo").fill(to);
    await tab.getByRole("button", { name: "Revisar y mandar" }).click();
    await expect(tab.getByRole("main")).toContainText(to);
  };
  const [first, second] = [
    `pestana-a+${stamp()}@mechaboard.test`,
    `pestana-b+${stamp()}@mechaboard.test`,
  ];
  const tab = await page.context().newPage();
  await review(page, first);
  await review(tab, second);
  await page.getByRole("button", { name: "Mandarla" }).click();
  await expect(
    toast(
      page,
      "alert",
      "Esta invitación cambió en otra pestaña. Revise la que se ve ahora antes de mandarla.",
    ),
  ).toBeVisible();
  await expect(page.getByRole("main")).toContainText(second);
  const { rows } = await db.query(
    "SELECT count(*)::int AS n FROM shop_invitations WHERE email = ANY($1)",
    [[first, second]],
  );
  expect(rows).toEqual([{ n: 0 }]);
});

test("an existing account is invited to another shop: from its row in Talleres, or by the general form on its own", async ({
  page,
  browser,
}) => {
  const admin = `admin-otro+${stamp()}@mechaboard.test`;
  await signUp(page, admin, "Guillermo Ñ");
  await listAdmin(admin);
  await page.goto("/admin");
  await page.getByRole("button", { name: "Configurar mi app" }).click();
  await scanAndConfirm(page);

  const owner = await (await newContext(browser)).newPage();
  const ownerEmail = `duena-otro+${stamp()}@mechaboard.test`;
  const first = `Taller Primero ${stamp()}`;
  await registerShop(owner, ownerEmail, "Dueña Otro Ñ", first);

  // «Invitarle a otro taller»: the account exists, so only the new shop's name.
  await page.goto("/admin/talleres");
  await page
    .getByRole("listitem")
    .filter({ hasText: first })
    .getByRole("link", { name: "Invitarle a otro taller" })
    .click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Invitarle a otro taller" }),
  ).toBeVisible();
  const main = page.getByRole("main");
  await expect(main).toContainText(ownerEmail);
  await expect(page.getByLabel("Nombre de la persona")).toHaveCount(0);
  await shots(page, "admin-otro-taller");
  const second = `Taller Segundo ${stamp()}`;
  await page.getByLabel("Nombre del taller nuevo").fill(second);
  await page.getByRole("button", { name: "Revisar y mandar" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "¿La manda a este correo?" }),
  ).toBeVisible();
  await expect(main).toContainText(
    "La invitación es para abrir otro taller: no se le piden sus datos.",
  );
  await expect(page.getByText("Para", { exact: true })).toHaveCount(0);
  await shots(page, "admin-otro-taller-revisar");
  await page.getByRole("button", { name: "Mandarla" }).click();
  await expect(page).toHaveURL(/\/admin\/invitaciones/);
  await expect(
    page
      .getByRole("list", { name: "Pendientes" })
      .getByRole("listitem")
      .filter({ hasText: second }),
  ).toContainText("Cuenta existente: otro taller");
  const kindOf = async (shopName: string) =>
    (
      await db.query(
        "SELECT kind, person_name FROM shop_invitations WHERE shop_name = $1",
        [shopName],
      )
    ).rows;
  expect(await kindOf(second)).toEqual([
    { kind: "existing_account", person_name: null },
  ]);

  // The owner opens it signed in: no «Sus datos», straight to the new shop's.
  await owner.goto(
    new URL(emailedLink(ownerEmail, "shop_invitation_emailed")).pathname,
  );
  await expect(
    owner.getByRole("heading", { level: 1, name: "Su otro taller" }),
  ).toBeVisible();
  await expect(owner.getByRole("main")).not.toContainText("Sus datos");
  await fillShop(owner, second);
  await owner.context().close();

  // The general form, with an address that has an account: the review says so, and the typed name goes.
  const member = `cuenta-otro+${stamp()}@mechaboard.test`;
  await createAccount(member);
  await named(member, "Cuenta Ñandú");
  const third = `Taller Tercero ${stamp()}`;
  await page.goto("/admin/invitar");
  await page.getByLabel("Nombre de la persona").fill("Nombre Que Sobra");
  await page.getByLabel("Nombre del taller").fill(third);
  await page.getByLabel("Correo").fill(member);
  await page.getByRole("button", { name: "Revisar y mandar" }).click();
  await expect(main).toContainText(
    `Ese correo ya tiene cuenta en ${brand.name}. La invitación es para abrir otro taller`,
  );
  await expect(main).not.toContainText("Nombre Que Sobra");
  await page.getByRole("button", { name: "Mandarla" }).click();
  await expect(page).toHaveURL(/\/admin\/invitaciones/);
  expect(await kindOf(third)).toEqual([
    { kind: "existing_account", person_name: null },
  ]);

  // A new address without a name: the name is asked for, at its field.
  await page.goto("/admin/invitar");
  await page
    .getByLabel("Nombre del taller")
    .fill(`Taller Sin Nombre ${stamp()}`);
  await page
    .getByLabel("Correo")
    .fill(`nuevo-sin-nombre+${stamp()}@mechaboard.test`);
  await page.getByRole("button", { name: "Revisar y mandar" }).click();
  await expect(
    page.getByLabel("Nombre de la persona"),
  ).toHaveAccessibleDescription(
    /^Ese correo no tiene cuenta todavía: escriba el nombre de la persona, por lo menos 2 letras\./,
  );
});
