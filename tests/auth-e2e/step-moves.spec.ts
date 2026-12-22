import type { Browser, Page } from "@playwright/test";
import pg from "pg";
import { signIn } from "../support/auth";
import { arranged, type Person, stepUrl } from "../support/damages";
import { expect, test } from "../support/test";
import { toast } from "../support/toasts";

// Moving between a reception's steps saves what was typed and never asks; leaving the reception asks with three choices (F2-I3, docs/forms.md).
const NO_SCRIPTS = "**/_next/static/chunks/**/*.js";
const db = new pg.Pool({ connectionString: process.env.DIRECT_URL });
test.afterAll(() => db.end());
const { team, written, draft } = arranged(db);

const MOVED =
  "No cambió de paso: lo marcado no se puede guardar así. Corríjalo y elija el paso de nuevo.";
const LEFT =
  "No salió de la recepción: lo marcado no se puede guardar así. Corríjalo, o salga sin guardar.";

const row = (id: string) =>
  db
    .query(
      "SELECT step, revision, reported, brought_by_name FROM receptions WHERE id = $1",
      [id],
    )
    .then((r) => r.rows[0]);
const at = (id: string, n: number) => new RegExp(`recepcion=${id}&paso=${n}$`);
const words = (page: Page) =>
  page.getByRole("textbox", { name: "Lo que dice el cliente" });
// Step 3 loaded: its shortcuts come with the scripts, so its field is hydrated (React rewrites a textarea's value then).
async function typable(page: Page) {
  await expect(
    page.getByRole("group", { name: "Toque lo que reporta" }),
  ).toBeVisible();
  return words(page);
}
// A step of the list: a button on a step's form, a link elsewhere; the phone's step header opens it.
const chosen = (page: Page, title: string) =>
  page
    .getByRole("list", { name: "Pasos" })
    .getByRole("button", { name: new RegExp(`^${title}`) })
    .or(
      page
        .getByRole("list", { name: "Pasos" })
        .getByRole("link", { name: new RegExp(`^${title}`) }),
    );
async function go(page: Page, title: string) {
  await page.locator("summary", { hasText: /^Paso \d de 8/ }).click();
  await chosen(page, title).click();
}
const leave = (page: Page) =>
  page.getByRole("dialog", { name: "¿Guarda los cambios antes de salir?" });

// A draft with every step to 7 answered: step 8 is next.
async function ready(t: Awaited<ReturnType<typeof team>>) {
  const d = await draft(t, "automobile", 4);
  for (const set of [
    "damages = '[]', step = 5",
    "belongings = '[]', step = 6",
    "photos_none_reason = 'Sin cámara.', step = 7",
  ])
    await written(
      t.reception,
      `UPDATE receptions SET ${set} WHERE id = $1 RETURNING id`,
      [d.id],
    );
  return d;
}

test("a step chosen in the list saves what was typed and goes, never asking, on a phone and on a computer; an incomplete step is saved and marked; Enter is still «Seguir»", async ({
  page,
}) => {
  const t = await team("mover");
  const d = await ready(t);
  await signIn(page, t.reception.email);
  await page.goto(stepUrl(d.id, 8));

  // From step 8 to step 3, and back with a change: saved, no prompt.
  await go(page, "Qué reporta el cliente");
  await expect(page).toHaveURL(at(d.id, 3));
  await words(page).fill("Frenos y dirección.");
  await go(page, "Revisión y aceptación");
  await expect(page).toHaveURL(at(d.id, 8));
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(await row(d.id)).toMatchObject({
    step: 7,
    reported: "Frenos y dirección.",
  });

  // Emptied: saved as it is, the step marked, and «Recibir» waits for it.
  await go(page, "Qué reporta el cliente");
  await words(page).fill("");
  await go(page, "Revisión y aceptación");
  await expect(page).toHaveURL(at(d.id, 8));
  expect(await row(d.id)).toMatchObject({ step: 7, reported: null });
  const missing = page.locator("#faltan-pasos");
  await expect(
    missing.getByRole("link", { name: /^Paso 3, Qué reporta el cliente/ }),
  ).toBeVisible();
  await page.locator("summary", { hasText: /^Paso 8 de 8/ }).click();
  await expect(chosen(page, "Qué reporta el cliente")).toContainText(
    "Falta anotar",
  );

  // «Atrás» is a move too; nothing changed, nothing written.
  const { revision } = await row(d.id);
  await page.goto(stepUrl(d.id, 4));
  await page.getByRole("button", { name: "Atrás", exact: true }).click();
  await expect(page).toHaveURL(at(d.id, 3));
  expect((await row(d.id)).revision).toBe(revision);

  // Enter in a field saves as «Seguir», never as a step of the list.
  await page.goto(stepUrl(d.id, 2));
  await page.getByText("Lo trae otra persona").click();
  const name = page.getByRole("textbox", { name: "Nombre de quien lo trae" });
  await name.fill("Eva Ñ Trae");
  await name.press("Enter");
  await expect(page).toHaveURL(at(d.id, 3));
  expect((await row(d.id)).brought_by_name).toBe("Eva Ñ Trae");

  // On a computer the list stands beside the step: the same move.
  await page.setViewportSize({ width: 1440, height: 900 });
  await words(page).fill("Desde la computadora.");
  await chosen(page, "Revisión y aceptación").click();
  await expect(page).toHaveURL(at(d.id, 8));
  expect((await row(d.id)).reported).toBe("Desde la computadora.");
});

test("what cannot be saved keeps the person on the step, at its field, and the toast says why; step 8's typed name goes along with its moves", async ({
  page,
}) => {
  const t = await team("no-mover");
  const d = await ready(t);
  await signIn(page, t.reception.email);
  await page.goto(stepUrl(d.id, 2));
  await page.getByText("Lo trae otra persona").click();
  await page.getByRole("textbox", { name: "Su teléfono" }).fill("88881234");
  const before = await row(d.id);
  await go(page, "Qué reporta el cliente");
  await expect(toast(page, "alert", MOVED, "error")).toBeVisible();
  await expect(page).toHaveURL(at(d.id, 2));
  await expect(
    page.getByRole("textbox", { name: "Nombre de quien lo trae" }),
  ).toHaveAttribute("aria-invalid", "true");
  expect((await row(d.id)).revision).toBe(before.revision);

  // Step 8 saves only with «Recibir»: its name goes with the person between steps, and comes back.
  await page.goto(stepUrl(d.id, 8));
  const accepts = page.getByRole("textbox", { name: "Nombre de quien acepta" });
  await accepts.fill("Dora Ñ Acepta");
  await go(page, "Daños visibles");
  await expect(page).toHaveURL(at(d.id, 5));
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await go(page, "Revisión y aceptación");
  await expect(accepts).toHaveValue("Dora Ñ Acepta");
});

test("leaving the reception with changes asks: «Seguir editando», «Salir sin guardar» and «Guardar y salir», which saves under the same rule", async ({
  page,
}) => {
  const t = await team("salir");
  const d = await ready(t);
  await signIn(page, t.reception.email);
  await page.goto(stepUrl(d.id, 3));
  await (await typable(page)).fill("Primero.");
  const out = page.getByRole("link", { name: "Salir" });

  await out.click();
  await expect(leave(page)).toBeVisible();
  await leave(page).getByRole("button", { name: "Seguir editando" }).click();
  await expect(leave(page)).toBeHidden();
  await expect(words(page)).toHaveValue("Primero.");

  await out.click();
  await leave(page).getByRole("button", { name: "Salir sin guardar" }).click();
  await expect(page).toHaveURL(/\/app$/);
  expect((await row(d.id)).reported).toBe("Ruido al frenar.");

  // Emptied, as a move: saved, then out.
  await page.goto(stepUrl(d.id, 3));
  await (await typable(page)).fill("");
  await out.click();
  await leave(page).getByRole("button", { name: "Guardar y salir" }).click();
  await expect(page).toHaveURL(/\/app$/);
  expect(await row(d.id)).toMatchObject({ step: 7, reported: null });

  // What cannot be saved stays, said.
  await page.goto(stepUrl(d.id, 2));
  await page.getByText("Lo trae otra persona").click();
  await page.getByRole("textbox", { name: "Su teléfono" }).fill("88881234");
  await out.click();
  await leave(page).getByRole("button", { name: "Guardar y salir" }).click();
  await expect(toast(page, "alert", LEFT, "error")).toBeVisible();
  await expect(page).toHaveURL(at(d.id, 2));
});

async function as(browser: Browser, who: Person) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
  });
  const page = await context.newPage();
  await signIn(page, who.email);
  return page;
}

test("while a new customer is written on step 2, the list's steps are links: that form asks before one leaves it, the step's own typed too, and «Seguir editando» keeps what was typed", async ({
  page,
}) => {
  const t = await team("mover-nuevo");
  const d = await ready(t);
  const { revision } = await row(d.id);
  await signIn(page, t.reception.email);
  await page.goto(stepUrl(d.id, 2));
  // The step typed too, then out of sight behind the new customer: the one on screen asks.
  await page.getByText("Lo trae otra persona").click();
  await page
    .getByRole("textbox", { name: "Nombre de quien lo trae" })
    .fill("Eva Ñ Trae");
  await page.getByRole("link", { name: "El vehículo cambió de dueño" }).click();
  const owner = page.getByRole("region", { name: "¿De quién es ahora?" });
  const find = owner.getByRole("searchbox", { name: "Buscar al nuevo dueño" });
  await find.fill("rosa");
  await expect(owner.getByRole("status")).toHaveText("Nadie con «rosa».");
  await owner.getByRole("button", { name: "Cliente nuevo" }).click();
  const name = page.getByRole("textbox", {
    name: "Nombre completo",
    exact: true,
  });
  await name.fill("Rosa Ñ Nueva");
  await go(page, "Qué reporta el cliente");
  const asks = page.getByRole("dialog", {
    name: "Tiene cambios sin guardar. ¿Salir sin guardar?",
  });
  await expect(asks).toBeVisible();
  await expect(leave(page)).toHaveCount(0);
  await asks.getByRole("button", { name: "Seguir editando" }).click();
  await expect(page).toHaveURL(/paso=2/);
  await expect(name).toHaveValue("Rosa Ñ Nueva");
  expect((await row(d.id)).revision).toBe(revision);
});

test("another person's save of the same step meanwhile opens the conflict; «Guardar lo mío» saves and goes on to the step chosen", async ({
  browser,
}) => {
  const t = await team("choque");
  const d = await ready(t);
  const page = await as(browser, t.reception);
  await page.goto(stepUrl(d.id, 3));
  await (await typable(page)).fill("Lo mío.");
  await written(
    t.owner,
    "UPDATE receptions SET reported = 'Lo de la dueña.' WHERE id = $1 RETURNING id",
    [d.id],
  );
  await go(page, "Revisión y aceptación");
  const choice = page.getByRole("dialog");
  await expect(choice).toContainText("Lo de la dueña.");
  await choice.getByRole("button", { name: "Guardar lo mío" }).click();
  await expect(page).toHaveURL(at(d.id, 8));
  expect((await row(d.id)).reported).toBe("Lo mío.");
  await page.context().close();
});

test("without scripts, a step of the list sends the step's form: saved, then the step chosen; what cannot be saved comes back at its field", async ({
  page,
}) => {
  const t = await team("mover-sin");
  const d = await ready(t);
  await signIn(page, t.reception.email);
  await page.route(NO_SCRIPTS, (r) => r.abort());
  await page.goto(stepUrl(d.id, 3));
  await words(page).fill("Sin scripts.");
  await go(page, "Revisión y aceptación");
  await expect(page).toHaveURL(at(d.id, 8));
  expect(await row(d.id)).toMatchObject({ step: 7, reported: "Sin scripts." });

  // Back with «Atrás», from step 4: nothing changed, nothing written.
  const { revision } = await row(d.id);
  await page.goto(stepUrl(d.id, 4));
  await page.getByRole("button", { name: "Atrás", exact: true }).click();
  await expect(page).toHaveURL(at(d.id, 3));
  expect((await row(d.id)).revision).toBe(revision);

  // What cannot be saved comes back to the step, at its field, with why.
  await page.goto(stepUrl(d.id, 2));
  await page.getByText("Lo trae otra persona").click();
  await page.getByRole("textbox", { name: "Su teléfono" }).fill("88881234");
  await go(page, "Qué reporta el cliente");
  await expect(page).toHaveURL(/paso=2/);
  await expect(toast(page, "alert", MOVED, "error")).toBeVisible();
  await expect(
    page.getByRole("textbox", { name: "Nombre de quien lo trae" }),
  ).toHaveAttribute("aria-invalid", "true");
  expect((await row(d.id)).revision).toBe(revision);
});
