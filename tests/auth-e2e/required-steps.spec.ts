import type { Page } from "@playwright/test";
import pg from "pg";
import { signIn } from "../support/auth";
import {
  arranged,
  chipOf,
  next,
  stepRefused,
  stepSettled,
  stepUrl,
  toReceiving,
} from "../support/damages";
import { expect, test } from "../support/test";

// Steps 3, 4 and 6 required, each with its «none» (R8, F2-H3): steps 3 and 4 and receiving here; 5 in damages.spec.ts, 6 in belongings.spec.ts.
const NO_SCRIPTS = "**/_next/static/chunks/**/*.js";
const db = new pg.Pool({ connectionString: process.env.DIRECT_URL });
test.afterAll(() => db.end());
const { team, written, draft } = arranged(db);

const saved = (id: string) =>
  db
    .query(
      "SELECT step, reported, odometer_km, odometer_unreadable, fuel, fuel_unreadable FROM receptions WHERE id = $1",
      [id],
    )
    .then((r) => r.rows[0]);
const at = (id: string, n: number) => new RegExp(`recepcion=${id}&paso=${n}$`);
const words = (page: Page) =>
  page.getByRole("textbox", { name: "Lo que dice el cliente" });
const km = (page: Page) =>
  page.getByRole("textbox", { name: "Kilometraje", exact: true });
const kmBox = (page: Page) =>
  page.getByRole("checkbox", { name: "No se puede leer el kilometraje" });
const fuelBox = (page: Page) =>
  page.getByRole("checkbox", { name: "No se puede ver el combustible" });
const fuel = (page: Page) => page.getByRole("group", { name: "Combustible" });
const level = (page: Page, name: string) =>
  page.getByRole("radio", { name, exact: true });

const REPORT_MISSING =
  "Anote qué reporta el cliente: es la razón por la que trae el vehículo.";
// The field's hint follows its problem: a first visit has no reading before.
const KM_MISSING =
  "Escriba el kilometraje, o marque «No se puede leer el kilometraje». Primera visita: no hay lectura anterior.";
const FUEL_MISSING =
  "Elija cuánto combustible tiene, o marque «No se puede ver el combustible».";

test("steps 3 and 4 are required: «Seguir» with nothing is step 3's own message and step 4's two fields' (F2-I2), and a tile or a «none» settles each", async ({
  page,
}) => {
  const t = await team("requeridos");
  const d = await draft(t, "automobile", 2);
  await signIn(page, t.reception.email);

  // Step 3 empty: the step's own message, its content marked, nothing saved.
  await page.goto(stepUrl(d.id, 3));
  await next(page);
  await stepRefused(page, REPORT_MISSING);
  await expect(words(page)).toHaveAccessibleDescription("");
  await expect(page).toHaveURL(at(d.id, 3));
  expect(await saved(d.id)).toMatchObject({ step: 2, reported: null });

  // One tile is enough, and settles the message.
  await page.getByRole("button", { name: "Frenos" }).click();
  await stepSettled(page, REPORT_MISSING);
  await next(page);
  await expect(page).toHaveURL(at(d.id, 4));
  expect(await saved(d.id)).toMatchObject({ step: 3, reported: "Frenos." });

  // Step 4 empty: the mileage and the fuel, each said at its own field.
  await next(page);
  await expect(km(page)).toHaveAccessibleDescription(KM_MISSING);
  await expect(fuel(page)).toHaveAccessibleDescription(FUEL_MISSING);
  await expect(page).toHaveURL(at(d.id, 4));
  expect((await saved(d.id)).step).toBe(3);

  // Its two «none» settle it.
  await chipOf(page, "No se puede leer el kilometraje").click();
  await chipOf(page, "No se puede ver el combustible").click();
  await next(page);
  await expect(page).toHaveURL(at(d.id, 5));
  expect(await saved(d.id)).toMatchObject({
    step: 4,
    odometer_km: null,
    odometer_unreadable: true,
    fuel: null,
    fuel_unreadable: true,
  });

  // Back on step 4, both shown as saved.
  await page.getByRole("button", { name: "Atrás", exact: true }).click();
  await expect(page).toHaveURL(at(d.id, 4));
  await expect(kmBox(page)).toBeChecked();
  await expect(fuelBox(page)).toBeChecked();
});

test("step 4's «none» and its value hold each other, by tap and by keyboard; a disabled part says why", async ({
  page,
}) => {
  const t = await team("lectura");
  const d = await draft(t, "automobile", 2);
  await written(
    t.reception,
    "UPDATE receptions SET reported = 'Ruido.', step = 3 WHERE id = $1 RETURNING id",
    [d.id],
  );
  await signIn(page, t.reception.email);
  await page.goto(stepUrl(d.id, 4));

  // A mileage written: its checkbox is held, says why, and a tap or Space leaves it off.
  await km(page).fill("45300");
  await expect(kmBox(page)).toHaveAttribute("aria-disabled", "true");
  await expect(kmBox(page)).toHaveAccessibleDescription(
    "Para elegirlo, borre primero el kilometraje.",
  );
  await chipOf(page, "No se puede leer el kilometraje").click({ force: true });
  await expect(kmBox(page)).not.toBeChecked();
  await kmBox(page).focus();
  await page.keyboard.press("Space");
  await expect(kmBox(page)).not.toBeChecked();

  // The mileage cleared: the checkbox, by keyboard; now the field is held, and says why.
  await km(page).fill("");
  await expect(kmBox(page)).not.toHaveAttribute("aria-disabled");
  await kmBox(page).focus();
  await page.keyboard.press("Space");
  await expect(kmBox(page)).toBeChecked();
  await expect(km(page)).toHaveAttribute("aria-disabled", "true");
  await expect(km(page)).toHaveAccessibleDescription(
    /Desmarque «No se puede leer el kilometraje» para escribirlo\./,
  );
  await km(page).focus();
  await page.keyboard.type("12");
  await expect(km(page)).toHaveValue("");

  // A level chosen by tap: the fuel's checkbox is held and says why.
  await page.getByText("½", { exact: true }).click();
  await expect(level(page, "Medio")).toBeChecked();
  await expect(fuelBox(page)).toHaveAttribute("aria-disabled", "true");
  await expect(fuelBox(page)).toHaveAccessibleDescription(
    "Para elegirlo, quite primero el nivel de combustible.",
  );
  await chipOf(page, "No se puede ver el combustible").click({ force: true });
  await expect(fuelBox(page)).not.toBeChecked();

  // «Quitar el nivel», then the checkbox: the levels are held, said at the gauge, and a tap or Space picks none.
  await page.getByRole("button", { name: "Quitar el nivel" }).click();
  await expect(level(page, "Medio")).not.toBeChecked();
  await chipOf(page, "No se puede ver el combustible").click();
  await expect(fuelBox(page)).toBeChecked();
  await expect(fuel(page)).toHaveAccessibleDescription(
    "Desmarque «No se puede ver el combustible» para elegir el nivel.",
  );
  await expect(level(page, "Lleno")).toHaveAttribute("aria-disabled", "true");
  // Each level says why too: arrowing between them announces no group's description.
  await expect(level(page, "Lleno")).toHaveAccessibleDescription(
    "Desmarque «No se puede ver el combustible» para elegir el nivel.",
  );
  await page.getByText("¼", { exact: true }).click({ force: true });
  await expect(level(page, "Un cuarto")).not.toBeChecked();
  await level(page, "Lleno").focus();
  await page.keyboard.press("Space");
  await expect(level(page, "Lleno")).not.toBeChecked();
  await page.keyboard.press("ArrowLeft");
  await expect(fuel(page).getByRole("radio", { checked: true })).toHaveCount(0);

  // The checkbox off by keyboard: a level again, and on.
  await fuelBox(page).focus();
  await page.keyboard.press("Space");
  await expect(fuelBox(page)).not.toBeChecked();
  await page.getByText("¾", { exact: true }).click();
  await next(page);
  await expect(page).toHaveURL(at(d.id, 5));
  expect(await saved(d.id)).toMatchObject({
    step: 4,
    odometer_km: null,
    odometer_unreadable: true,
    fuel: 3,
    fuel_unreadable: false,
  });
});

// A refusal shows what was sent, cleared values included, never the saved ones (docs/forms.md).
for (const scripts of [true, false])
  test(`step 4 saved, then its mileage removed and its level cleared: refused, both shown empty ${scripts ? "with" : "without"} scripts`, async ({
    page,
  }) => {
    const t = await team(scripts ? "vaciado" : "vaciadosin");
    const d = await draft(t, "automobile", 2);
    await written(
      t.reception,
      "UPDATE receptions SET reported = 'Ruido.', odometer_km = 45300, fuel = 2, step = 4 WHERE id = $1 RETURNING id",
      [d.id],
    );
    await signIn(page, t.reception.email);
    if (!scripts) await page.route(NO_SCRIPTS, (r) => r.abort());
    await page.goto(stepUrl(d.id, 4));
    await expect(km(page)).toHaveValue(/^45\D?300$/);
    await expect(level(page, "Medio")).toBeChecked();

    await km(page).fill("");
    if (scripts)
      await page.getByRole("button", { name: "Quitar el nivel" }).click();
    else await page.getByRole("radio", { name: "Sin nivel" }).check();
    await next(page);
    await expect(km(page)).toHaveAccessibleDescription(KM_MISSING);
    await expect(fuel(page)).toHaveAccessibleDescription(FUEL_MISSING);
    await expect(km(page)).toHaveValue("");
    await expect(level(page, "Medio")).not.toBeChecked();
    if (!scripts)
      await expect(
        page.getByRole("radio", { name: "Sin nivel" }),
      ).toBeChecked();
    expect(await saved(d.id)).toMatchObject({ odometer_km: 45300, fuel: 2 });
  });

test("without scripts: an empty step 3 said at the top of the page, step 4 at its fields, a value with its «none» refused at the checkbox, then saved", async ({
  page,
}) => {
  const t = await team("lecturasin");
  const d = await draft(t, "automobile", 2);
  await signIn(page, t.reception.email);
  await page.route(NO_SCRIPTS, (r) => r.abort());

  // Step 3 empty.
  await page.goto(stepUrl(d.id, 3));
  await next(page);
  await expect(page).toHaveURL(/&paso=3&respuesta=[\w-]+$/);
  await stepRefused(page, REPORT_MISSING);
  expect((await saved(d.id)).step).toBe(2);
  await words(page).fill("Ruido al frenar.");
  await next(page);
  await expect(page).toHaveURL(at(d.id, 4));

  // Step 4 empty: «Sin nivel» is the gauge's empty choice before the scripts.
  await expect(page.getByRole("radio", { name: "Sin nivel" })).toBeChecked();
  await next(page);
  await expect(page).toHaveURL(/&paso=4&respuesta=[\w-]+$/);
  await expect(km(page)).toHaveAccessibleDescription(KM_MISSING);
  await expect(fuel(page)).toHaveAccessibleDescription(FUEL_MISSING);

  // A mileage and its «none», a level and its «none»: each refused at its checkbox.
  await km(page).fill("45300");
  await chipOf(page, "No se puede leer el kilometraje").click();
  await page.getByText("½", { exact: true }).click();
  await chipOf(page, "No se puede ver el combustible").click();
  await next(page);
  await expect(page).toHaveURL(/&paso=4&respuesta=[\w-]+$/);
  await expect(kmBox(page)).toHaveAccessibleDescription(
    "Hay un kilometraje escrito. Bórrelo, o desmarque «No se puede leer el kilometraje».",
  );
  await expect(fuelBox(page)).toHaveAccessibleDescription(
    "Hay un nivel elegido. Quítelo, o desmarque «No se puede ver el combustible».",
  );
  expect(await saved(d.id)).toMatchObject({
    step: 3,
    odometer_km: null,
    odometer_unreadable: false,
  });

  // What was sent comes back, as sent (docs/forms.md): the mileage alone, and the fuel's «none», saved.
  await expect(km(page)).toHaveValue("45300");
  await expect(kmBox(page)).toBeChecked();
  await expect(level(page, "Medio")).toBeChecked();
  await expect(fuelBox(page)).toBeChecked();
  await chipOf(page, "No se puede leer el kilometraje").click();
  await page.getByRole("radio", { name: "Sin nivel" }).check();
  await next(page);
  await expect(page).toHaveURL(at(d.id, 5));
  expect(await saved(d.id)).toMatchObject({
    step: 4,
    odometer_km: 45300,
    odometer_unreadable: false,
    fuel: null,
    fuel_unreadable: true,
  });
});

test("a step its answer no longer settles (the vehicle's type changed under step 5's marks): the summary marks it, and «Recibir» waits; without scripts the server refuses it", async ({
  page,
}) => {
  const t = await team("faltan");
  const d = await draft(t);
  // Step 5 saved with a car's trunk, step 6 with «No deja nada», step 7 without photos; then the car is a motorcycle, which has no trunk.
  await written(
    t.reception,
    `UPDATE receptions SET damages = '[{"zone":"trunk","kinds":["dent"]}]', belongings = '[]', photos_none_reason = 'Sin cámara en esta prueba.', step = 7 WHERE id = $1 RETURNING id`,
    [d.id],
  );
  await db.query("UPDATE vehicles SET type = 'motorcycle' WHERE id = $1", [
    d.vehicle,
  ]);
  await signIn(page, t.reception.email);
  await page.goto(stepUrl(d.id, 8));
  const missing = page.locator("[data-notice]").filter({
    hasText: "Antes de recibir, complete estos pasos",
  });
  await expect(missing.getByRole("listitem")).toHaveText([
    "Paso 5, Daños visibles: falta anotar los daños.",
  ]);
  await expect(
    page.getByRole("definition").filter({ hasText: "Falta anotar los daños." }),
  ).toHaveCount(1);

  // Everything else ready: «Recibir» is held, says why, and a tap receives nothing; by link too (F2-J3).
  await page
    .getByText("El cliente revisó y está de acuerdo", { exact: true })
    .click();
  const receive = page.getByRole("button", { name: "Recibir" });
  await expect(receive).toHaveAttribute("aria-disabled", "true");
  await expect(receive).toHaveAccessibleDescription(
    /^Antes de recibir, complete estos pasos/,
  );
  await receive.click({ force: true });
  await expect(page).toHaveURL(at(d.id, 8));
  await chipOf(page, "El cliente no está: aceptará por enlace").click();
  await expect(receive).toHaveAttribute("aria-disabled", "true");
  await receive.click({ force: true });
  await expect(page).toHaveURL(at(d.id, 8));
  expect((await saved(d.id)).step).toBe(7);

  // Without scripts the button is a plain submit: the server refuses, at the step lacking.
  await page.route(NO_SCRIPTS, (r) => r.abort());
  await page.reload();
  await page
    .getByText("El cliente revisó y está de acuerdo", { exact: true })
    .click();
  await page
    .getByRole("textbox", { name: "Nombre de quien acepta" })
    .fill("Ana Ñ Acepta");
  await receive.click({ force: true });
  await expect(page).toHaveURL(/&paso=8&respuesta=[\w-]+$/);
  await expect(
    page.getByText("Primero anote los daños, en el paso 5."),
  ).toHaveCount(1);
  const { rows } = await db.query(
    "SELECT status FROM receptions WHERE id = $1",
    [d.id],
  );
  expect(rows).toEqual([{ status: "draft" }]);

  // The step's link goes there; once it is saved on the motorcycle's drawing, the summary drops it and «Recibir» is free.
  await page.unroute(NO_SCRIPTS);
  await page.goto(stepUrl(d.id, 8));
  await missing.getByRole("link", { name: /^Paso 5/ }).click();
  await expect(page).toHaveURL(at(d.id, 5));
  await chipOf(page, "Sin daños visibles").click();
  await toReceiving(page);
  await expect(missing).toHaveCount(0);
  await expect(receive).not.toHaveAttribute("aria-disabled", "true");
});

test("before the scripts, a reading's «Desmarque…» is said at its field too (F2-J5)", async ({
  page,
}) => {
  const t = await team("notalectura");
  const d = await draft(t);
  await written(
    t.reception,
    "UPDATE receptions SET fuel = NULL, fuel_unreadable = true WHERE id = $1 RETURNING id",
    [d.id],
  );
  await signIn(page, t.reception.email);
  await page.route(NO_SCRIPTS, (r) => r.abort());
  await page.goto(stepUrl(d.id, 4));
  await expect(km(page)).toHaveAccessibleDescription(
    /Desmarque «No se puede leer el kilometraje» para escribirlo\./,
  );
  const why =
    "Desmarque «No se puede ver el combustible» para elegir el nivel.";
  await expect(fuel(page)).toHaveAccessibleDescription(why);
  await expect(level(page, "Lleno")).toHaveAccessibleDescription(why);
});
