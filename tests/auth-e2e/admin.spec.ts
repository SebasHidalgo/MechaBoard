import type { Locator, Page } from "@playwright/test";
import pg from "pg";
import { codes, latestCode, signUp } from "../support/auth";
import { emailed, emailedLink } from "../support/fake-mail";
import { shots } from "../support/shots";
import { toast } from "../support/toasts";
import { totp } from "../support/totp";
import { expect, test } from "../support/test";

// Administración (R11, amendments 2 and 6): two factors, then invitations to open a shop.
const db = new pg.Pool({ connectionString: process.env.DIRECT_URL });
test.afterAll(() => db.end());
// The day's 20 count every invitation Administración wrote: earlier runs' go first.
test.beforeAll(() =>
  db.query(
    `DELETE FROM shop_invitations
     WHERE email LIKE '%@mechaboard.test' AND used_at IS NULL
       AND created_at > now() - interval '24 hours'`,
  ),
);

const stamp = () => `${Date.now()}${Math.floor(Math.random() * 1000)}`;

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
  await page.getByLabel("Código").fill(code);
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

async function scanAndConfirm(page: Page) {
  await expect(
    page.getByRole("heading", { level: 1, name: "Escanee el código" }),
  ).toBeVisible();
  await expect(
    page.getByRole("img", { name: "Código QR para su app autenticadora" }),
  ).toBeVisible();
  const secret = (await page.locator("code").innerText()).replace(/\s/g, "");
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
  test.setTimeout(300_000);
  const admin = `admin+${stamp()}@mechaboard.test`;
  await signUp(page, admin, "Guillermo Ñ");

  // Not listed: the page does not exist.
  await page.goto("/admin");
  await expect(
    page.getByRole("heading", { level: 1, name: "No encontramos esa página" }),
  ).toBeVisible();

  await db.query(
    "INSERT INTO platform_admins (profile_id) SELECT id FROM auth.users WHERE email = $1",
    [admin],
  );
  await page.goto("/admin");
  await expect(
    page.getByRole("heading", {
      level: 1,
      name: "Primero, su segundo factor",
    }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Configurar" }).click();
  await expect(
    page.getByRole("heading", {
      level: 1,
      name: "Configure su segundo factor",
    }),
  ).toBeVisible();
  await shots(page, "admin-seguridad-1");
  await page.getByRole("link", { name: "Configurar mi app" }).click();
  await shots(page, "admin-seguridad-2-qr");
  const phone = await scanAndConfirm(page);

  // Amendment 2: one app is not enough to be safe; the page says to add a backup.
  await expect(page.getByText("Celular", { exact: true })).toBeVisible();
  await expect(page.getByRole("main")).toContainText(
    "Agregue una segunda app de respaldo",
  );
  await shots(page, "admin-seguridad-3-una");
  await page.getByRole("link", { name: "Agregar otra app" }).click();
  await scanAndConfirm(page);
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

  // A resend: a new link; the old one reads replaced.
  await row.getByRole("button", { name: "Reenviar" }).click();
  await page.getByRole("button", { name: "Sí, reenviar" }).click();
  await expect(
    toast(page, "status", `Invitación enviada a ${invitee}.`),
  ).toBeVisible();
  const second = emailedLink(invitee, "shop_invitation_emailed");
  expect(second).not.toBe(first);
  const old = await (await browser.newContext()).newPage();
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

  // Amendment 6: the log as the database wrote it, the address masked.
  await page.goto("/admin/registro");
  const log = page.getByRole("main");
  await expect(log).toContainText(
    "Lo escribe solo la base de datos, y ninguna pantalla ni ningún rol de la aplicación lo puede cambiar ni borrar.",
  );
  await expect(log).toContainText(
    `Guillermo Ñ escribió una invitación a i•••@mechaboard.test para abrir ${shop}.`,
  );
  await expect(log).toContainText(
    `Guillermo Ñ mandó la invitación a i•••@mechaboard.test para abrir ${shop}.`,
  );
  await expect(log).toContainText(
    `Guillermo Ñ mandó otra vez la invitación a i•••@mechaboard.test (${shop}), con un enlace nuevo.`,
  );
  await expect(log).toContainText(
    `Guillermo Ñ anuló la invitación a i•••@mechaboard.test (${shop}).`,
  );
  await expect(log).not.toContainText(invitee);
  await shots(page, "admin-registro");

  // Another browser: the email code is not enough; the app's code on the way in.
  const other = await (await browser.newContext()).newPage();
  const seen = (await codes(admin)).length;
  await other.goto("/entrar?next=/admin");
  await other.getByLabel("Correo").fill(admin);
  await other.getByRole("button", { name: "Enviarme un código" }).click();
  await typeCode(
    other,
    await latestCode(admin, seen),
    "Entrar",
    other.getByRole("heading", { level: 1, name: "Su código de seguridad" }),
  );
  await other.getByRole("link", { name: "Escribir el código" }).click();
  await expect(other).toHaveURL(/\/admin\/verificar/);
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
});

test("an invitation whose email does not go out says so, and can be retried", async ({
  page,
}) => {
  test.setTimeout(240_000);
  const admin = `admin-fallo+${stamp()}@mechaboard.test`;
  await signUp(page, admin, "Guillermo Ñ");
  await db.query(
    "INSERT INTO platform_admins (profile_id) SELECT id FROM auth.users WHERE email = $1",
    [admin],
  );
  await page.goto("/admin/seguridad?nueva=1");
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
