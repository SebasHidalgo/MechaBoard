import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Page,
} from "@playwright/test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import pg from "pg";
import { CANTONS } from "../../src/lib/costa-rica";
import { pathOf } from "../support/app-url";
import { toast } from "../support/toasts";
import { signIn, signUp } from "../support/auth";

// Against the local stack (Mailpit gives the codes); the database arranges what the UI cannot.

const db = new pg.Pool({ connectionString: process.env.DIRECT_URL });
test.afterAll(() => db.end());

// Screenshots at 390 px for the report, when AUTH_SHOTS names a folder; `wide` adds 1440 px.
const shots = process.env.AUTH_SHOTS;
async function shot(page: Page, name: string, wide = false) {
  if (!shots) return;
  const take = (width: number) =>
    page.screenshot({
      path: `${shots}/${name}-${width}.png`,
      fullPage: true,
      animations: "disabled",
    });
  await take(390);
  if (!wide) return;
  await page.setViewportSize({ width: 1440, height: 900 });
  await take(1440);
  await page.setViewportSize({ width: 390, height: 844 });
}

// The last invitation email the server "sent" to an address (faked into PILOT_FAKE_LOG).
function emailedLink(to: string) {
  const lines = readFileSync(process.env.PILOT_FAKE_LOG!, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l) as { event: string; to?: string; link?: string });
  const hit = [...lines]
    .reverse()
    .find((l) => l.event === "invitation_emailed" && l.to === to);
  if (!hit?.link)
    throw new Error(`No invitation email to ${to} in the fake log`);
  return pathOf(hit.link);
}

// The headings of the sections Ajustes shows this person, in order.
const sections = (p: Page) =>
  p.getByRole("main").getByRole("heading", { level: 2 }).allTextContents();
const paraiso = CANTONS.find((c) => c.name === "Paraíso")!.code;

// The members list, apart from the pending invitations and the history.
const members = (p: Page) => p.getByRole("list", { name: "Personas" });

const userId = async (email: string) =>
  (await db.query("SELECT id FROM auth.users WHERE email = $1", [email]))
    .rows[0].id as string;

test.describe.serial("the team page", () => {
  const stamp = Date.now();
  const ownerEmail = `duena+${stamp}@mechaboard.test`;
  const otherEmail = `otro+${stamp}@mechaboard.test`;
  let owner: Page;
  let other: BrowserContext;
  let otherPage: Page;
  let shopId: string;
  let inviteUrl: string;
  let emailUrl: string;

  test.beforeAll(async ({ browser }: { browser: Browser }) => {
    // Chromium needs the clipboard permissions; WebKit refuses them when the page is created.
    const ctx = await browser.newContext({
      ...test.info().project.use,
      ...(browser.browserType().name() === "chromium"
        ? { permissions: ["clipboard-read", "clipboard-write"] }
        : {}),
    });
    owner = await ctx.newPage();
    other = await browser.newContext(test.info().project.use);
    otherPage = await other.newPage();
  });

  test("an owner invites a mechanic by link", async () => {
    test.setTimeout(120_000);
    await signUp(owner, ownerEmail, "Begoña Núñez");
    await expect(owner).toHaveURL(/\/crear-taller$/);
    await owner.getByLabel("Nombre del taller").fill("Taller Ñ Equipo");
    await owner.getByLabel("Provincia").selectOption({ label: "San José" });
    await owner.getByLabel("Cantón").selectOption({ label: "Desamparados" });
    await owner.getByLabel(/Teléfono del taller/).fill("2222-3333");
    await owner.getByRole("button", { name: "Crear taller" }).click();
    await expect(owner).toHaveURL(/\/app$/);
    // This run's shop, not a same-named one from an earlier run: the one this owner owns.
    shopId = (
      await db.query(
        `SELECT s.id FROM shops s JOIN memberships m ON m.shop_id = s.id
         WHERE m.profile_id = $1 AND m.role = 'owner' AND s.name = 'Taller Ñ Equipo'`,
        [await userId(ownerEmail)],
      )
    ).rows[0].id;

    await owner.getByRole("link", { name: "Ajustes" }).first().click();
    await expect(owner).toHaveURL(/\/app\/ajustes$/);
    expect(await sections(owner)).toEqual([
      "Datos del taller",
      "Equipo",
      "Zona delicada",
    ]);
    await expect(
      owner.getByRole("button", { name: "Guardar cambios" }),
    ).toBeVisible();
    await expect(
      owner.getByRole("heading", { name: "Traspasar el taller" }),
    ).toBeVisible();
    await expect(
      owner.getByRole("button", { name: "Salir del taller" }),
    ).toBeVisible();
    await shot(owner, "ajustes-dueno");
    await owner.getByRole("link", { name: /^Equipo/ }).click();
    await expect(owner).toHaveURL(/\/app\/ajustes\/equipo$/);
    await expect(owner.getByRole("heading", { name: "Equipo" })).toBeVisible();
    // The team page has no hand-over or leaving any more, and leads back to Ajustes.
    await expect(
      owner.getByRole("heading", { name: "Traspasar el taller" }),
    ).toHaveCount(0);
    await expect(
      owner.getByRole("button", { name: "Salir del taller" }),
    ).toHaveCount(0);
    await expect(
      owner.getByRole("main").getByRole("link", { name: "Ajustes" }),
    ).toBeVisible();
    await shot(owner, "equipo");
    // The owner is listed with their role, and has no "remove" on themself.
    const me = members(owner)
      .getByRole("listitem")
      .filter({ hasText: "Begoña Núñez" });
    await expect(me).toContainText("Dueño");
    await expect(me.getByRole("button", { name: /Quitar/ })).toHaveCount(0);

    // Invite by link: an owner may offer every role.
    await owner.getByRole("radio", { name: "Por enlace" }).click();
    const role = owner.getByLabel("Rol de la persona invitada");
    await expect(role.locator("option")).toHaveText([
      "Dueño",
      "Administrador",
      "Recepción",
      "Mecánico",
    ]);
    await role.selectOption("mechanic");
    await owner.getByRole("button", { name: "Crear enlace" }).click();
    const link = owner.getByLabel("Enlace de invitación");
    await expect(link).toBeVisible();
    inviteUrl = await link.inputValue();
    expect(inviteUrl).toMatch(/\/invitacion\/[A-Za-z0-9_-]{40,}$/);
    // Share by WhatsApp with the link in the message, or copy it.
    const wa = owner.getByRole("link", { name: "Enviar por WhatsApp" });
    const href = (await wa.getAttribute("href")) ?? "";
    expect(href.startsWith("https://wa.me/?text=")).toBe(true);
    expect(decodeURIComponent(href)).toContain(inviteUrl);
    await expect(owner.getByText("Enlace de invitación creado.")).toBeVisible();
    await owner.getByRole("button", { name: "Copiar enlace" }).click();
    await expect(owner.getByText("Enlace copiado.")).toBeVisible();
    await shot(owner, "invitar");
    // It is now pending, with the role and who invited.
    const pending = owner.getByRole("region", {
      name: "Invitaciones pendientes",
    });
    await expect(pending).toContainText("Mecánico");
    await expect(pending).toContainText("Begoña Núñez");
    await expect(
      pending.getByRole("button", { name: "Revocar" }).first(),
    ).toBeVisible();

    // Invite by email: the address, the role, and the email leaves (faked) with its own link.
    await owner.getByRole("radio", { name: "Por correo" }).click();
    await owner.getByLabel("Correo de la persona").fill(otherEmail);
    await role.selectOption("mechanic");
    await owner.getByRole("button", { name: "Enviar invitación" }).click();
    await expect(
      owner.getByText(`Invitación enviada a ${otherEmail}.`),
    ).toBeVisible();
    await expect(pending).toContainText(otherEmail);
    await expect(
      pending.getByRole("button", { name: "Reenviar" }),
    ).toBeVisible();
    await shot(owner, "invitar-correo");
    emailUrl = emailedLink(otherEmail);
    expect(emailUrl).toMatch(/\/invitacion\/[A-Za-z0-9_-]{40,}$/);
    // The same address twice is refused, with the reason.
    await owner.getByLabel("Correo de la persona").fill(otherEmail);
    await owner.getByRole("button", { name: "Enviar invitación" }).click();
    // A problem with the address stays at the address, never a toast.
    await expect(owner.getByLabel("Correo de la persona")).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    await expect(owner.locator("#invite-email-error")).toContainText(
      "ya tiene una invitación pendiente",
    );
    await expect(toast(owner, "alert", "invitación pendiente")).toHaveCount(0);
    // "Reenviar" sends a fresh link; the first one now says it was replaced.
    await pending.getByRole("button", { name: "Reenviar" }).click();
    await owner
      .getByRole("dialog")
      .getByRole("button", { name: "Sí, reenviar" })
      .click();
    await expect(
      owner.getByText(`Invitación reenviada a ${otherEmail}.`),
    ).toBeVisible();
    const replaced = emailUrl;
    await expect.poll(() => emailedLink(otherEmail)).not.toBe(replaced);
    emailUrl = emailedLink(otherEmail);
    await owner.goto(replaced);
    await expect(
      owner.getByText(
        "Este enlace fue reemplazado por uno más reciente; revise su correo.",
      ),
    ).toBeVisible();
    // Bound to its address: the owner's account cannot take it.
    await owner.goto(emailUrl);
    await expect(
      owner.getByText(/para otra dirección de correo/),
    ).toBeVisible();
    await expect(owner.getByRole("button", { name: "Aceptar" })).toHaveCount(0);
    await owner.goto("/app/ajustes/equipo");
  });

  test("a second person accepts the link after signing in, and lands in the shop", async () => {
    test.setTimeout(120_000);
    // Signed out: the emailed link sends them to sign in and brings them back.
    await otherPage.goto(emailUrl);
    await expect(otherPage).toHaveURL(/\/entrar\?next=%2Finvitacion%2F/);
    await signUp(otherPage, otherEmail, "Toño Ibáñez", otherPage.url());
    await expect(otherPage).toHaveURL(/\/invitacion\//);
    await expect(
      otherPage.getByRole("heading", { name: "Entrar a Taller Ñ Equipo" }),
    ).toBeVisible();
    await expect(
      otherPage.getByRole("definition").filter({ hasText: "Mecánico" }),
    ).toBeVisible();
    await shot(otherPage, "invitacion");
    await otherPage.getByRole("button", { name: "Aceptar" }).click();
    await expect(otherPage).toHaveURL(/\/app$/);
    await expect(
      otherPage.getByRole("heading", { name: "Taller Ñ Equipo" }),
    ).toBeVisible();
    // Every role has "Ajustes" in the shell; nobody has "Equipo" there any more.
    await expect(
      otherPage.getByRole("link", { name: "Ajustes" }).first(),
    ).toBeVisible();
    await expect(otherPage.getByRole("link", { name: "Equipo" })).toHaveCount(
      0,
    );
    // The link is used: opening it again says so.
    await otherPage.goto(emailUrl);
    await expect(otherPage.getByText(/ya fue usado/)).toBeVisible();
    // Accepting an unused link to a shop they are already in says so.
    await otherPage.goto(pathOf(inviteUrl));
    await otherPage.getByRole("button", { name: "Aceptar" }).click();
    await expect(
      otherPage.getByText("Usted ya es parte de este taller."),
    ).toBeVisible();
  });

  test("inviting by email someone already in the shop sends nothing: an alert says who", async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const invitations = async () =>
      (
        await db.query(
          "SELECT count(*)::int AS n FROM invitations WHERE shop_id = $1 AND email = $2",
          [shopId, otherEmail],
        )
      ).rows[0].n as number;
    const emails = () =>
      readFileSync(process.env.PILOT_FAKE_LOG!, "utf8")
        .split("\n")
        .filter((l) => l.includes(`"to":"${otherEmail}"`)).length;
    const refused = async () => {
      const [rows, sent] = [await invitations(), emails()];
      await owner.goto("/app/ajustes/equipo");
      await owner.getByRole("radio", { name: "Por correo" }).click();
      await owner
        .getByLabel("Correo de la persona")
        .fill(otherEmail.toUpperCase());
      await owner.getByRole("button", { name: "Enviar invitación" }).click();
      await expect(owner.locator("#invite-email-error")).toHaveText(
        "Toño Ibáñez ya es parte del taller.",
      );
      await expect(owner.getByLabel("Correo de la persona")).toHaveAttribute(
        "aria-invalid",
        "true",
      );
      expect(await invitations()).toBe(rows);
      expect(emails()).toBe(sent);
    };
    // He signed up with the code.
    await refused();
    await shot(owner, "ya-es-parte");
    // A profile from before the fix has no address; his next sign-in stores it.
    await db.query("UPDATE profiles SET email = NULL WHERE id = $1", [
      await userId(otherEmail),
    ]);
    const again = await browser.newContext(test.info().project.use);
    await signIn(await again.newPage(), otherEmail);
    await again.close();
    await refused();
  });

  test("the owner changes the new member's role, then removes them", async () => {
    test.setTimeout(120_000);
    await owner.goto("/app/ajustes/equipo");
    const row = members(owner)
      .getByRole("listitem")
      .filter({ hasText: "Toño Ibáñez" });
    await expect(row).toContainText("Mecánico");
    const select = row.getByLabel("Rol de Toño Ibáñez");
    // Choosing a role opens the confirmation; nothing applies yet.
    await select.selectOption("admin");
    const dialog = owner.getByRole("dialog");
    await expect(dialog).toContainText("Cambiar el rol de Toño Ibáñez");
    await expect(dialog).toContainText("Podrá");
    await expect(dialog).toContainText("invitar y quitar recepcionistas");
    await shot(owner, "dialogo-rol");
    await dialog.getByRole("button", { name: "Cancelar" }).click();
    await expect(dialog).toBeHidden();
    await expect(select).toHaveValue("mechanic");
    await expect(row).toContainText("Mecánico");
    // Confirming applies it and says so.
    await select.selectOption("reception");
    await expect(owner.getByRole("dialog")).toContainText(
      "Sus permisos no cambian",
    );
    await owner
      .getByRole("dialog")
      .getByRole("button", { name: "Sí, cambiar" })
      .click();
    await expect(owner.getByText("Rol de Toño Ibáñez cambiado.")).toBeVisible();
    await shot(owner, "toast-exito");
    // The mode is chosen first: a re-render would put the controlled hidden field back.
    await owner.getByRole("radio", { name: "Por enlace" }).click();
    await owner.evaluate(() => {
      const field = document.querySelector<HTMLInputElement>(
        'input[name="shopId"]',
      );
      if (field) field.value = "00000000-0000-4000-8000-000000000000";
    });
    await owner.getByRole("button", { name: "Crear enlace" }).click();
    await expect(
      owner.getByText("Esta página es de otro taller. Vuelva a cargarla."),
    ).toBeVisible();
    await shot(owner, "toast-error");
    await owner.reload();
    await expect(row).toContainText("Recepción");
    await expect(select).toHaveValue("reception");
    // Recepción reads the same for everyone: their profile offers no choice.
    await otherPage.goto("/app/perfil");
    await expect(otherPage.getByText("Su rol", { exact: true })).toBeVisible();
    await expect(
      otherPage.getByText("Recepción", { exact: true }),
    ).toBeVisible();
    await expect(otherPage.getByRole("radio")).toHaveCount(0);
    await shot(otherPage, "perfil-recepcion", true);
    // Removing asks in the destructive dialog; cancelling changes nothing.
    await row.getByRole("button", { name: "Quitar del taller" }).click();
    await expect(owner.getByRole("dialog")).toContainText("Esto no se deshace");
    await shot(owner, "dialogo-quitar");
    await owner
      .getByRole("dialog")
      .getByRole("button", { name: "Cancelar" })
      .click();
    await expect(owner.getByRole("dialog")).toBeHidden();
    await expect(row).toBeVisible();
    // Removed from a second page while this one still shows them.
    const second = await owner.context().newPage();
    await second.goto("/app/ajustes/equipo");
    const there = members(second)
      .getByRole("listitem")
      .filter({ hasText: "Toño Ibáñez" });
    await there.getByRole("button", { name: "Quitar del taller" }).click();
    await second
      .getByRole("dialog")
      .getByRole("button", { name: "Sí, quitar" })
      .click();
    await expect(
      second.getByText("Toño Ibáñez ya no está en el taller."),
    ).toBeVisible();
    await expect(there).toHaveCount(0);
    await second.close();
    // On the first page, unreloaded, the change is refused: a toast over the open sheet says why.
    await select.selectOption("mechanic");
    const sheet = owner.getByRole("dialog");
    await sheet.getByRole("button", { name: "Sí, cambiar" }).click();
    const refusal = toast(
      owner,
      "status",
      "Eso ya no está en el taller. Vuelva a cargar la página.",
    );
    await expect(refusal).toBeVisible();
    await expect(sheet).toBeVisible();
    await expect(sheet.getByRole("status")).toHaveCount(0);
    await expect(
      sheet.getByRole("button", { name: "Sí, cambiar" }),
    ).toBeEnabled();
    await shot(owner, "dialogo-rechazo", true);
    await sheet.getByRole("button", { name: "Cancelar" }).click();
    await expect(sheet).toBeHidden();
    await owner.reload();
    await expect(
      members(owner).getByRole("listitem").filter({ hasText: "Toño Ibáñez" }),
    ).toHaveCount(0);
    // The removed person's next request gets a notice, not a redirect from inside the streamed page.
    await otherPage.goto("/app");
    await expect(
      otherPage.getByRole("heading", { name: "Ya no tiene un taller" }),
    ).toBeVisible();
    await otherPage.getByRole("link", { name: "Crear su taller" }).click();
    await expect(otherPage).toHaveURL(/\/crear-taller$/);
  });

  test("an admin may invite reception or mechanics only, and cannot act on owners or admins", async () => {
    await db.query(
      "INSERT INTO memberships (shop_id, profile_id, role) VALUES ($1, $2, 'admin')",
      [shopId, await userId(otherEmail)],
    );
    await otherPage.goto("/app/ajustes/equipo");
    await expect(
      otherPage.getByRole("heading", { name: "Equipo" }),
    ).toBeVisible();
    await expect(
      otherPage.getByLabel("Rol de la persona invitada").locator("option"),
    ).toHaveText(["Recepción", "Mecánico"]);
    const ownerRow = members(otherPage)
      .getByRole("listitem")
      .filter({ hasText: "Begoña Núñez" });
    await expect(ownerRow).toContainText("Dueño");
    await expect(ownerRow.getByRole("combobox")).toHaveCount(0);
    await expect(ownerRow.getByRole("button")).toHaveCount(0);
    const self = members(otherPage)
      .getByRole("listitem")
      .filter({ hasText: "Toño Ibáñez" });
    await expect(self.getByRole("combobox")).toHaveCount(0);
    // No history for an admin.
    await expect(
      otherPage.getByRole("heading", { name: "Historial" }),
    ).toHaveCount(0);
    // In Ajustes: the details to edit, the team, and leaving; no hand-over.
    await otherPage.goto("/app/ajustes");
    expect(await sections(otherPage)).toEqual([
      "Datos del taller",
      "Equipo",
      "Zona delicada",
    ]);
    await expect(
      otherPage.getByRole("button", { name: "Guardar cambios" }),
    ).toBeVisible();
    await expect(
      otherPage.getByRole("heading", { name: "Traspasar el taller" }),
    ).toHaveCount(0);
    await expect(
      otherPage.getByRole("button", { name: "Salir del taller" }),
    ).toBeVisible();
    await shot(otherPage, "ajustes-admin");
  });

  test("a mechanic opening /app/ajustes/equipo by URL is refused, and leaves from Ajustes", async () => {
    test.setTimeout(120_000);
    await db.query(
      "UPDATE memberships SET role = 'mechanic' WHERE shop_id = $1 AND profile_id = $2",
      [shopId, await userId(otherEmail)],
    );
    await otherPage.goto("/app/ajustes/equipo");
    await expect(otherPage.getByText("Sin acceso")).toBeVisible();
    await expect(
      otherPage.getByRole("heading", { name: "Equipo" }),
    ).toHaveCount(0);
    await expect(otherPage.getByRole("list", { name: "Personas" })).toHaveCount(
      0,
    );
    // Ajustes for a mechanic: the details read-only, no team, and leaving.
    await otherPage.getByRole("link", { name: "Volver a Ajustes" }).click();
    await expect(otherPage).toHaveURL(/\/app\/ajustes$/);
    expect(await sections(otherPage)).toEqual([
      "Datos del taller",
      "Zona delicada",
    ]);
    await expect(otherPage.getByLabel("Nombre del taller")).toHaveCount(0);
    await expect(
      otherPage.getByRole("button", { name: "Guardar cambios" }),
    ).toHaveCount(0);
    await expect(
      otherPage.getByText(
        "Solo el dueño y la administración cambian estos datos.",
      ),
    ).toBeVisible();
    await expect(
      otherPage.getByRole("heading", { name: "Traspasar el taller" }),
    ).toHaveCount(0);
    await shot(otherPage, "ajustes-mecanico");
    // Leaving: the confirmation, then the next page says so.
    await otherPage.getByRole("button", { name: "Salir del taller" }).click();
    await otherPage
      .getByRole("dialog")
      .getByRole("button", { name: "Sí, salir" })
      .click();
    await expect(otherPage).toHaveURL(/\/crear-taller/);
    await expect(toast(otherPage, "status", "Salió del taller.")).toBeVisible();
    // Back in for the tests that follow, as a mechanic again.
    await db.query(
      "INSERT INTO memberships (shop_id, profile_id, role) VALUES ($1, $2, 'mechanic')",
      [shopId, await userId(otherEmail)],
    );
  });

  test("expired and revoked links say what happened", async () => {
    // Expired: created as such (after it was created), since expires_at is immutable.
    await db.query("DELETE FROM invitations WHERE token_hash = $1", [
      createHash("sha256").update("expirado".padEnd(43, "x")).digest("hex"),
    ]);
    const token = "expirado".padEnd(43, "x");
    await db.query(
      `INSERT INTO invitations (shop_id, role, token_hash, invited_by, created_at, expires_at)
       VALUES ($1, 'mechanic', $2, $3, now() - interval '8 days', now() - interval '1 hour')`,
      [
        shopId,
        createHash("sha256").update(token).digest("hex"),
        await userId(ownerEmail),
      ],
    );
    await otherPage.goto(`/invitacion/${token}`);
    await expect(otherPage.getByText(/venció/)).toBeVisible();
    await expect(
      otherPage.getByRole("button", { name: "Aceptar" }),
    ).toHaveCount(0);

    // Revoked from the team page.
    await owner.goto("/app/ajustes/equipo");
    await owner.getByRole("radio", { name: "Por enlace" }).click();
    await owner
      .getByLabel("Rol de la persona invitada")
      .selectOption("reception");
    await owner.getByRole("button", { name: "Crear enlace" }).click();
    const url = await owner.getByLabel("Enlace de invitación").inputValue();
    const pending = owner.getByRole("region", {
      name: "Invitaciones pendientes",
    });
    await pending
      .getByRole("listitem")
      .filter({ hasText: "Recepción" })
      .getByRole("button", { name: "Revocar" })
      .click();
    // The request fails on the way: the sheet stays open and says so, and confirming again works.
    const sheet = owner.getByRole("dialog");
    await owner.route("**/app/ajustes/equipo", (route) =>
      route.request().method() === "POST" ? route.abort() : route.continue(),
    );
    await sheet.getByRole("button", { name: "Sí, revocar" }).click();
    // Over the open sheet: visible, read out (in the accessibility tree) and closable.
    const offline = toast(
      owner,
      "alert",
      "No hay conexión. Revise su internet e intente de nuevo.",
    );
    await expect(offline).toBeVisible();
    await offline.getByRole("button", { name: "Cerrar aviso" }).click();
    await expect(offline).toHaveCount(0);
    await expect(sheet).toBeVisible();
    await owner.unroute("**/app/ajustes/equipo");
    // While the answer is held, neither Cancel, Esc nor the backdrop closes the sheet.
    let answer = () => {};
    const held = new Promise<void>((r) => (answer = r));
    await owner.route("**/app/ajustes/equipo", async (route) => {
      if (route.request().method() === "POST") await held;
      await route.continue();
    });
    await sheet.getByRole("button", { name: "Sí, revocar" }).click();
    await expect(
      sheet.getByRole("button", { name: "Un momento…" }),
    ).toBeDisabled();
    await expect(
      sheet.getByRole("button", { name: "Cancelar" }),
    ).toBeDisabled();
    await shot(owner, "dialogo-pendiente");
    await owner.keyboard.press("Escape");
    await owner.mouse.click(195, 40);
    await expect(sheet).toBeVisible();
    answer();
    await expect(owner.getByText("Invitación revocada.")).toBeVisible();
    await expect(sheet).toBeHidden();
    await owner.unroute("**/app/ajustes/equipo");
    await expect(
      pending.getByRole("listitem").filter({ hasText: "Recepción" }),
    ).toHaveCount(0);
    await otherPage.goto(pathOf(url));
    await expect(otherPage.getByText(/fue revocado/)).toBeVisible();
  });

  test("the owner edits the shop's details: they persist and are in the history", async () => {
    await owner.goto("/app/ajustes");
    await owner.getByLabel("Provincia").selectOption({ label: "Cartago" });
    await owner.getByLabel("Cantón").selectOption({ label: "Paraíso" });
    await owner.getByLabel(/Teléfono del taller/).fill("123");
    await owner.getByRole("button", { name: "Guardar cambios" }).click();
    await expect(
      owner.getByText("Escriba los 8 dígitos del teléfono del taller."),
    ).toBeVisible();
    await owner.getByLabel(/Teléfono del taller/).fill("2551 0000");
    await owner.getByRole("button", { name: "Guardar cambios" }).click();
    const saved = owner.getByText("Datos del taller guardados.");
    await expect(saved).toBeVisible();
    await owner.reload();
    await expect(owner.getByLabel("Cantón")).toHaveValue(paraiso);
    await expect(owner.getByLabel(/Teléfono del taller/)).toHaveValue(
      "2551-0000",
    );
    await owner.goto("/app/ajustes/equipo");
    await expect(
      owner.getByRole("region", { name: "Historial" }),
    ).toContainText(
      "Begoña Núñez cambió la ubicación y el teléfono del taller.",
    );
  });

  test("the old team address leads to the new one", async () => {
    const landed = await owner.goto("/app/equipo");
    await expect(owner).toHaveURL(/\/app\/ajustes\/equipo$/);
    const hop = await landed?.request().redirectedFrom()?.response();
    expect(hop?.status()).toBe(308);
    await owner.goto("/app/equipo/historial");
    await expect(owner).toHaveURL(/\/app\/ajustes\/equipo\/historial$/);
  });

  test("the last owner cannot leave, and is told why", async () => {
    await owner.goto("/app/ajustes");
    await owner.getByRole("button", { name: "Salir del taller" }).click();
    const blocked = owner.getByRole("dialog");
    await expect(blocked).toContainText(/único dueño|única dueña/);
    await shot(owner, "dialogo-salir-bloqueado");
    await expect(
      blocked.getByRole("button", { name: "Sí, salir" }),
    ).toHaveCount(0);
    await blocked.getByRole("button", { name: "Entendido" }).click();
    await expect(blocked).toBeHidden();
    // Focus went back to the button that opened it.
    await expect(
      owner.getByRole("button", { name: "Salir del taller" }),
    ).toBeFocused();
    // Still the owner, still in the shop.
    await owner.goto("/app");
    await expect(
      owner.getByRole("heading", { name: "Taller Ñ Equipo" }),
    ).toBeVisible();
    // The history is there for the owner, in Spanish.
    await owner.goto("/app/ajustes/equipo");
    const history = owner.getByRole("region", { name: "Historial" });
    // The team page keeps the last three; the rest is on the full page.
    await expect(history).toContainText("invitó");
    await expect(history.getByRole("listitem")).toHaveCount(3);
    await shot(owner, "historial");
    // The full view: numbered pages, owners only.
    await owner.getByRole("link", { name: "Ver todo el historial" }).click();
    await expect(owner).toHaveURL(/\/app\/ajustes\/equipo\/historial$/);
    await expect(
      owner.getByRole("heading", { name: "Historial" }),
    ).toBeVisible();
    await expect(owner.getByRole("main")).toContainText("quitó");
    expect(
      await owner.getByRole("main").getByRole("listitem").count(),
    ).toBeGreaterThan(3);
    await shot(owner, "historial-completo");
    await otherPage.goto("/app/ajustes/equipo/historial");
    await expect(
      otherPage.getByText("El historial es del dueño"),
    ).toBeVisible();
    await owner.goto("/app/ajustes/equipo");
  });

  test("the owner chooses the feminine form, and every label follows", async () => {
    await owner
      .getByRole("button", { name: "Su cuenta: Begoña Núñez" })
      .click();
    await owner.getByRole("link", { name: "Mi perfil" }).click();
    await expect(owner).toHaveURL(/\/app\/perfil$/);
    await expect(owner.getByLabel("Nombre y apellido")).toHaveValue(
      "Begoña Núñez",
    );
    // The phone keeps the shop's validation: 8 digits.
    await owner.getByLabel(/Teléfono/).fill("123");
    await owner.getByRole("button", { name: "Guardar" }).click();
    await expect(owner.getByText(/Escriba los 8 dígitos/)).toBeVisible();
    await owner.getByLabel(/Teléfono/).fill("8123-4567");
    await owner.getByRole("radio", { name: "Dueña" }).check({ force: true });
    await owner.getByRole("button", { name: "Guardar" }).click();
    await expect(toast(owner, "status", "Cambios guardados.")).toBeVisible();
    await shot(owner, "perfil");
    // The menu and the team list read the chosen form.
    await owner
      .getByRole("button", { name: "Su cuenta: Begoña Núñez" })
      .click();
    await expect(
      owner.getByRole("dialog").getByText("Dueña", { exact: true }),
    ).toBeVisible();
    await owner.keyboard.press("Escape");
    await owner.goto("/app/ajustes/equipo");
    await expect(
      members(owner).getByRole("listitem").filter({ hasText: "Begoña Núñez" }),
    ).toContainText("Dueña");
  });
});
