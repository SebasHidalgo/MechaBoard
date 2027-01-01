import type { Browser, BrowserContext, Page } from "@playwright/test";
import pg from "pg";
import { signIn } from "../support/auth";
import {
  arranged,
  chipOf,
  next,
  stepUrl,
  STEP_7,
  throughReading,
  type Person,
} from "../support/damages";
import { hears, presence } from "../support/live";
import { expect, test } from "../support/test";
import { toast } from "../support/toasts";

// Step 6 shared by two people (F2-G2; docs/realtime.md): a thing added on one phone reaches the other, and two saves at once ask.
const db = new pg.Pool({ connectionString: process.env.DIRECT_URL });
test.afterAll(() => db.end());
const { team, draftPast5, saved } = arranged(db);

const PHONE = { width: 390, height: 844 };
// Each person in a context of their own, closed after the test, pass or fail.
const opened: BrowserContext[] = [];
test.afterEach(async () => {
  await Promise.all(opened.splice(0).map((c) => c.close()));
});
async function as(browser: Browser, who: Person, viewport = PHONE) {
  const context = await browser.newContext({ viewport });
  opened.push(context);
  const page = await context.newPage();
  await signIn(page, who.email);
  return page;
}
const item = (page: Page, name: string) =>
  page.getByRole("checkbox", { name, exact: true });
const chip = (page: Page, name: string) =>
  page.locator("label").filter({ hasText: new RegExp(`^${name}$`) });
const running = (page: Page) =>
  page.locator('button[aria-label="Llanta de repuesto: una más"]');

test("two phones on the belongings' step: a thing added on one appears on the other; what is being chosen is never drawn over, and «Ver cambios» compares", async ({
  browser,
}) => {
  const t = await team("vivo6");
  const d = await draftPast5(t);
  const owner = await as(browser, t.owner);
  const lucia = await as(browser, t.reception);
  await owner.goto(stepUrl(d.id, 6));
  await lucia.goto(stepUrl(d.id, 6));
  await expect(running(owner)).toBeAttached();
  await expect(running(lucia)).toBeAttached();
  for (const page of [owner, lucia]) await hears(page, `:reception:${d.id}`);
  await expect(presence(owner)).toHaveText(
    `${t.reception.name} también está en esta recepción, en el paso 6, Pertenencias.`,
  );

  // Nothing unsaved on the owner's side: her step gets the thing, and says who added it.
  await chip(lucia, "Gata").click();
  await chip(lucia, "Llanta de repuesto").click();
  await lucia
    .getByRole("button", { name: "Llanta de repuesto: una más" })
    .click();
  await lucia
    .getByRole("textbox", { name: /^Nota/ })
    .fill("Todo en la cajuela");
  await next(lucia);
  await expect(lucia).toHaveURL(STEP_7);
  await expect(item(owner, "Gata")).toBeChecked();
  await expect(item(owner, "Llanta de repuesto")).toBeChecked();
  await expect(
    owner.getByRole("textbox", { name: "Llanta de repuesto: cuántas" }),
  ).toHaveValue("2");
  await expect(owner.getByRole("textbox", { name: /^Nota/ })).toHaveValue(
    "Todo en la cajuela",
  );
  await expect(
    owner.getByText(`${t.reception.name} actualizó este paso.`),
  ).toBeVisible();

  // The owner chooses something and does not save: another save draws nothing over it, and the notice says who.
  await chip(owner, "Documentos").click();
  await lucia.goto(stepUrl(d.id, 6));
  await expect(running(lucia)).toBeAttached();
  await chip(lucia, "Gata").click();
  await chip(lucia, "Herramientas").click();
  await next(lucia);
  await expect(lucia).toHaveURL(STEP_7);
  await expect(
    owner.getByText(
      `${t.reception.name} guardó este paso mientras usted escribía`,
    ),
  ).toBeVisible();
  await expect(item(owner, "Documentos")).toBeChecked();
  await expect(item(owner, "Gata")).toBeChecked();
  await expect(item(owner, "Herramientas")).not.toBeChecked();

  // Both versions in words; hers kept, on purpose, with its line in the trail.
  await owner.getByRole("button", { name: "Ver cambios" }).click();
  const dialog = owner.getByRole("dialog");
  await expect(dialog).toContainText("Pertenencias");
  await expect(dialog).toContainText("Herramientas");
  await expect(dialog).toContainText("Documentos");
  await dialog.getByRole("button", { name: "Guardar lo mío" }).click();
  await expect(toast(owner, "status", "Se guardó lo suyo.")).toBeVisible();
  expect(await saved(d.id)).toMatchObject({
    belongings: [
      { item: "spare_tire", qty: 2 },
      { item: "jack" },
      { item: "documents" },
    ],
    belongings_note: "Todo en la cajuela",
    updated_by: t.owner.id,
  });
  const { rows } = await db.query(
    "SELECT actor_id, detail FROM membership_events WHERE vehicle_id = $1 AND action = 'reception.replaced'",
    [d.vehicle],
  );
  expect(rows).toEqual([{ actor_id: t.owner.id, detail: "belongings" }]);
});

test("both save the belongings at once, on phones: the dialog, and «Usar lo de …» draws theirs", async ({
  browser,
}) => {
  const t = await team("choque6");
  const d = await draftPast5(t);
  const owner = await as(browser, t.owner);
  // The owner's screen hears nothing: the save itself meets the other one.
  await owner.routeWebSocket(/\/realtime\/v1\/websocket/, (ws) =>
    ws.close({ code: 1006 }),
  );
  const lucia = await as(browser, t.reception);
  await owner.goto(stepUrl(d.id, 6));
  await lucia.goto(stepUrl(d.id, 6));
  await expect(running(owner)).toBeAttached();
  await expect(running(lucia)).toBeAttached();

  await chip(lucia, "No deja nada").click();
  await next(lucia);
  await expect(lucia).toHaveURL(STEP_7);
  await chip(owner, "Objetos de valor").click();
  await next(owner);
  const dialog = owner.getByRole("dialog");
  await expect(dialog).toContainText(
    `${t.reception.name} guardó este paso mientras usted escribía`,
  );
  await expect(dialog).toContainText("No deja nada");
  await expect(dialog).toContainText("Objetos de valor");
  // The refused save left her choice where it was; the dialog hides the page from roles.
  await expect(owner.locator('input[name="item_valuables"]')).toBeChecked();
  await dialog
    .getByRole("button", { name: `Usar lo de ${t.reception.name}` })
    .click();
  await expect(dialog).toBeHidden();
  await expect(item(owner, "Objetos de valor")).not.toBeChecked();
  await expect(item(owner, "No deja nada")).toBeChecked();
  expect(await saved(d.id)).toMatchObject({
    belongings: [],
    updated_by: t.reception.id,
  });
});

test("a reception discarded while someone chooses the belongings: they stay to read, and «Empezar otra con esto» brings them back after the steps before them", async ({
  browser,
}) => {
  const t = await team("idas6");
  const d = await draftPast5(t);
  const owner = await as(browser, t.owner);
  const lucia = await as(browser, t.reception);
  await lucia.goto(stepUrl(d.id, 6));
  await expect(running(lucia)).toBeAttached();
  await hears(lucia, `:reception:${d.id}`);
  await chip(lucia, "Llanta de repuesto").click();
  await lucia
    .getByRole("button", { name: "Llanta de repuesto: una más" })
    .click();
  await chip(lucia, "Otro").click();
  await lucia.getByRole("textbox", { name: "¿Qué más deja?" }).fill("Paraguas");
  await lucia.getByRole("textbox", { name: /^Nota/ }).fill("Todo atrás");
  await owner.goto(stepUrl(d.id, 6));
  await owner.getByRole("button", { name: "Descartar recepción" }).click();
  await owner
    .getByRole("dialog")
    .getByRole("button", { name: "Descartar", exact: true })
    .click();
  await expect(owner).toHaveURL(/\/app\/recibir$/);
  await expect(
    lucia.getByRole("heading", { level: 1, name: "Esta recepción ya no está" }),
  ).toBeVisible();
  const kept = lucia.getByRole("textbox", {
    name: "Pertenencias",
    exact: true,
  });
  await expect(kept).toHaveValue("Llanta de repuesto (2)\nParaguas");
  await expect(kept).not.toBeEditable();
  await expect(
    lucia.getByRole("textbox", { name: "Nota de las pertenencias" }),
  ).toHaveValue("Todo atrás");

  // The new draft stops at the report's step, which is required and never carried (F2-H3): the belongings wait for theirs.
  await lucia
    .getByRole("button", { name: "Empezar otra con esto", exact: true })
    .click();
  await expect(lucia).toHaveURL(
    (url) =>
      url.searchParams.get("paso") === "3" &&
      /^[0-9a-f-]{36}$/.test(url.searchParams.get("recepcion") ?? "") &&
      url.searchParams.get("recepcion") !== d.id,
  );
  await expect(
    toast(
      lucia,
      "status",
      "Primero anote lo que reporta el cliente: lo que escribió vuelve en su paso.",
    ),
  ).toBeVisible();
  const second = new URL(lucia.url()).searchParams.get("recepcion")!;
  await throughReading(lucia);
  await chipOf(lucia, "Sin daños visibles").click();
  await next(lucia);
  await expect(lucia).toHaveURL((url) => url.searchParams.get("paso") === "6");
  await expect(item(lucia, "Llanta de repuesto")).toBeChecked();
  await expect(
    lucia.getByRole("textbox", { name: "Llanta de repuesto: cuántas" }),
  ).toHaveValue("2");
  await expect(item(lucia, "Otro")).toBeChecked();
  await expect(
    lucia.getByRole("textbox", { name: "¿Qué más deja?" }),
  ).toHaveValue("Paraguas");
  await expect(lucia.getByRole("textbox", { name: /^Nota/ })).toHaveValue(
    "Todo atrás",
  );
  expect((await saved(second)).belongings).toBeNull();
  await next(lucia);
  await expect(lucia).toHaveURL(STEP_7);
  expect(await saved(second)).toMatchObject({
    belongings: [
      { item: "spare_tire", qty: 2 },
      { item: "other", text: "Paraguas" },
    ],
    belongings_note: "Todo atrás",
  });
});

test("«Guardar lo mío» refused at its own field, then saved: the comparison closes, and what was chosen stays", async ({
  browser,
}) => {
  const t = await team("falta6");
  const d = await draftPast5(t);
  const owner = await as(browser, t.owner);
  const lucia = await as(browser, t.reception);
  await owner.goto(stepUrl(d.id, 6));
  await lucia.goto(stepUrl(d.id, 6));
  await expect(running(owner)).toBeAttached();
  await expect(running(lucia)).toBeAttached();
  await chip(lucia, "Documentos").click();
  await chip(lucia, "Otro").click();
  await chip(owner, "Gata").click();
  await next(owner);
  await expect(owner).toHaveURL(STEP_7);
  await lucia.getByRole("button", { name: "Ver cambios" }).click();
  const dialog = lucia.getByRole("dialog");
  await dialog.getByRole("button", { name: "Guardar lo mío" }).click();
  const words = lucia.getByRole("textbox", { name: "¿Qué más deja?" });
  await expect(words).toHaveAttribute("aria-invalid", "true");
  await words.fill("Paraguas");
  await next(lucia);
  await dialog.getByRole("button", { name: "Guardar lo mío" }).click();
  await expect(toast(lucia, "status", "Se guardó lo suyo.")).toBeVisible();
  await expect(dialog).toHaveCount(0);
  await expect(item(lucia, "Documentos")).toBeChecked();
  await expect(item(lucia, "Gata")).not.toBeChecked();
  await expect(words).toHaveValue("Paraguas");
});
