import { createHash } from "node:crypto";
import type { Page, Route } from "@playwright/test";
import pg from "pg";
import { signIn } from "../support/auth";
import { arranged, stepUrl } from "../support/damages";
import { codeField, linked } from "../support/link-code";
import { receiveAsOwner } from "../support/received";
import { choose } from "../support/select";
import { expect, test } from "../support/test";
import { toast } from "../support/toasts";
import { stamp } from "../support/unique";

// F2-K: a confirmed dialog gives the focus back to its button, and when that button's row then goes, to its list's heading; never lost to the page. With reduced motion the dialog is gone at once and the row after it, every time.
test.use({ reducedMotion: "reduce" });
const db = new pg.Pool({ connectionString: process.env.DIRECT_URL });
test.afterAll(() => db.end());
const arrange = arranged(db);
const { team } = arrange;

const focused = (page: Page) =>
  page.evaluate(() => document.activeElement?.tagName ?? null);
async function confirmed(page: Page, opener: string, yes: string) {
  await page.getByRole("button", { name: opener }).first().click();
  const sheet = page.getByRole("dialog");
  await sheet.getByRole("button", { name: yes }).click();
  await expect(sheet).toBeHidden();
}

test("revoking an invitation and removing a member: the focus goes to the list's heading as the row leaves", async ({
  page,
}) => {
  const t = await team("foco");
  const email = `foco+${stamp()}@mechaboard.test`;
  await db.query(
    `INSERT INTO invitations (shop_id, role, email, token_hash, invited_by, expires_at)
     VALUES ($1, 'mechanic', $2, $3, $4, now() + interval '7 days')`,
    [
      t.shopId,
      email,
      createHash("sha256").update(email).digest("hex"),
      t.owner.id,
    ],
  );
  await signIn(page, t.owner.email);
  await page.goto("/app/ajustes/equipo");
  await confirmed(page, "Revocar", "Sí, revocar");
  await expect(page.getByText("Por correo · invitó")).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: "Invitaciones pendientes" }),
  ).toBeFocused();

  await confirmed(page, `Quitar a ${t.mechanic.name} del taller`, "Sí, quitar");
  await expect(
    page.getByRole("button", {
      name: `Quitar a ${t.mechanic.name} del taller`,
    }),
  ).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Personas" })).toBeFocused();
});

test("revoking the customer's link: its button goes, and the focus stays in its section", async ({
  page,
}) => {
  const t = await team("focoenlace");
  const { id } = await linked(arrange, t);
  await signIn(page, t.reception.email);
  await page.goto(`/app/recepciones/${id}`);
  await confirmed(page, "Revocar", "Sí, revocar");
  await expect(
    page.getByRole("button", { name: "Reenviar enlace" }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Revocar" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Entrega" })).toBeFocused();
  expect(await focused(page)).not.toBe("BODY");
});

test("«Crear enlace» keeps the focus: on its button in Equipo, and in its section on a reception, whose button leaves (F2-K2)", async ({
  page,
}) => {
  const t = await team("focoCrear");
  await signIn(page, t.owner.email);
  await page.goto("/app/ajustes/equipo");
  await page.getByText("Por enlace", { exact: true }).click();
  await choose(page, "Rol de la persona invitada", "Mecánico");
  const create = page.getByRole("button", { name: "Crear enlace" });
  await create.focus();
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("textbox", { name: "Enlace de invitación" }),
  ).toBeVisible();
  await expect(create).toBeFocused();

  const { id } = await linked(arrange, t);
  await db.query("DELETE FROM reception_links WHERE reception_id = $1", [id]);
  await page.goto(`/app/recepciones/${id}`);
  await create.focus();
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("textbox", { name: "Enlace del cliente" }),
  ).toBeVisible();
  await expect(create).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Entrega" })).toBeFocused();
});

/** Pressed by the keyboard, its answer held at the door: the button waits and keeps the focus; then the answer goes on. */
async function keptWhileItWaits(page: Page, name: string | RegExp) {
  let release = () => {};
  const held = new Promise<void>((r) => (release = r));
  const hold = async (r: Route) => {
    if (r.request().method() === "POST") await held;
    await r.continue().catch(() => {});
  };
  await page.route("**/*", hold);
  const button = await page
    .getByRole("button", { name, exact: true })
    .filter({ visible: true })
    .elementHandle();
  await button!.focus();
  const sent = page.waitForRequest((r) => r.method() === "POST");
  await page.keyboard.press("Enter");
  await sent;
  await expect
    .poll(() => button!.getAttribute("aria-busy"), { message: `${name} waits` })
    .toBe("true");
  expect(
    await button!.evaluate((b) => document.activeElement === b),
    `${name} keeps the focus`,
  ).toBe(true);
  // A second press meanwhile sends nothing more.
  let more = 0;
  page.on("request", (r) => (more += r.method() === "POST" ? 1 : 0));
  await page.keyboard.press("Enter");
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(r)));
  expect(more, `${name} pressed twice`).toBe(0);
  release();
  await page.unroute("**/*", hold);
}

test("every button that saves keeps the focus while it waits: signing in, receiving, voiding (F2-L)", async ({
  page,
}) => {
  const t = await team("focoEspera");
  await page.goto("/entrar");
  await page.getByLabel("Correo").fill(t.reception.email);
  await keptWhileItWaits(page, "Enviarme un código");
  await expect(page).toHaveURL(/\/entrar\/codigo/);

  await signIn(page, t.reception.email);
  const d = await arrange.draft(t);
  await page.goto(stepUrl(d.id, 3));
  await keptWhileItWaits(page, "Seguir");
  await expect(page).toHaveURL(/&paso=4$/);
  await keptWhileItWaits(page, "Atrás");
  await expect(page).toHaveURL(/&paso=3$/);

  // Received at the counter, the customer without an email: their link asks for one.
  const counter = await arrange.draft(t);
  await receiveAsOwner(db, "id = $1", [counter.id], { set: "damages = '[]'" });
  await page.goto(`/app/recepciones/${counter.id}`);
  await page
    .getByLabel("Correo del cliente")
    .fill(`foco.${stamp()}@mechaboard.test`);
  await keptWhileItWaits(page, "Guardar correo");
  await expect(toast(page, "status", /correo/i)).toBeVisible();

  const { path } = await linked(arrange, t);
  await page.goto(path);
  await keptWhileItWaits(page, "Enviarme el código");
  await expect(codeField(page)).toBeVisible();
});

test("a dialog's button keeps the focus while it waits (F2-L)", async ({
  page,
}) => {
  const t = await team("focoDialogo");
  const { id } = await linked(arrange, t);
  await signIn(page, t.owner.email);
  await page.goto(`/app/recepciones/${id}/anular`);
  await page
    .getByRole("textbox", { name: "Por qué la anula" })
    .fill("Se recibió dos veces.");
  await page.getByRole("button", { name: "Anular recepción" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await keptWhileItWaits(page, "Sí, anular");
  await expect(page).toHaveURL(new RegExp(`/app/recepciones/${id}`));
});
