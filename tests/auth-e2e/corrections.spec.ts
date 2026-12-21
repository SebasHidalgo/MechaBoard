import type { Browser, BrowserContext, Page } from "@playwright/test";
import pg from "pg";
import { crDay, estimateShown } from "../../src/lib/acceptance";
import { dayShown } from "../../src/lib/calendar";
import { signIn } from "../support/auth";
import { withoutLive } from "../support/live";
import { arranged } from "../support/damages";
import { crDayIn, typeEstimate } from "../support/pickers";
import { receiveAsOwner } from "../support/received";
import { expect, test } from "../support/test";
import { toast } from "../support/toasts";

// Correcting and voiding a received reception (F2-H2; docs/f2.md, R12): each role, reception's day, the histories, no scripts, by keyboard; live in live.spec.ts.
const NO_SCRIPTS = "**/_next/static/chunks/**/*.js";
const db = new pg.Pool({ connectionString: process.env.DIRECT_URL });
test.afterAll(() => db.end());
const { team, written, draft } = arranged(db);
type Team = Awaited<ReturnType<typeof team>>;
type Person = Team["owner"];

const RECEPTION = (id: string, aviso?: string) =>
  new RegExp(`/app/recepciones/${id}${aviso ? `\\?aviso=${aviso}` : ""}$`);
const ACCEPTED = "El cliente revisó y está de acuerdo.";

// A reception received today, recorded at the counter: its report, reading, marks and belongings.
async function received(label: string) {
  const t = await team(label);
  const d = await draft(t, "automobile", 2);
  await written(
    t.reception,
    `UPDATE receptions SET step = 6, reported = 'Chilla al frenar.', odometer_km = 84500, fuel = 2, damages = '[{"zone":"hood","kind":"dent"}]', belongings = '[{"item":"jack"}]' WHERE id = $1 RETURNING id`,
    [d.id],
  );
  await receiveAsOwner(db, "id = $1", [d.id]);
  return { t, id: d.id, vehicle: d.vehicle };
}
// Received yesterday in Costa Rica, as only the database's owner can set it.
async function receivedYesterday(id: string) {
  const c = await db.connect();
  try {
    await c.query("BEGIN");
    await c.query("ALTER TABLE receptions DISABLE TRIGGER receptions_guard");
    await c.query(
      "UPDATE receptions SET received_at = received_at - interval '1 day' WHERE id = $1",
      [id],
    );
    await c.query("ALTER TABLE receptions ENABLE TRIGGER receptions_guard");
    await c.query("COMMIT");
  } catch (e) {
    await c.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}
const row = (id: string) =>
  db
    .query("SELECT * FROM receptions WHERE id = $1", [id])
    .then((r) => r.rows[0]);

// Each person in a context of their own, closed after the test, pass or fail.
const opened: BrowserContext[] = [];
test.afterEach(async () => {
  await Promise.all(opened.splice(0).map((c) => c.close()));
});
async function as(
  browser: Browser,
  who: Person,
  { width = 390, scripts = true } = {},
) {
  const context = await browser.newContext({
    viewport: { width, height: width > 500 ? 900 : 844 },
  });
  opened.push(context);
  const page = await context.newPage();
  await signIn(page, who.email);
  if (!scripts) await page.route(NO_SCRIPTS, (r) => r.abort());
  return page;
}
const corrections = (page: Page) =>
  page.getByRole("region", { name: "Correcciones" });
const correctLinks = (page: Page) =>
  page.getByRole("link", { name: /^Corregir/ });
const accepted = (page: Page) =>
  page.getByRole("figure", { name: /^Lo que aceptó, versión 1\.1$/ });

test("reception corrects the same day, on a phone: a part listed from what to what, the acceptance untouched; the estimated date on its own page and in its history; the histories say it, linked", async ({
  browser,
}) => {
  const { t, id, vehicle } = await received("corrige");
  const lucia = await as(browser, t.reception);
  await lucia.goto(`/app/recepciones/${id}`);
  await expect(
    lucia.getByText(
      "Puede corregir esta recepción hoy; desde mañana, solo Administración o el Dueño.",
    ),
  ).toBeVisible();
  await expect(
    lucia.getByRole("link", { name: "Anular recepción" }),
  ).toHaveCount(0);
  await expect(corrections(lucia)).toHaveCount(0);
  // Each link named for where it goes: the customer row's corrects who brought it, never the customer.
  await expect(
    lucia.getByRole("link", { name: "Corregir quién lo trae" }),
  ).toHaveAttribute("href", /paso=2$/);

  // What the customer reports: the step's own field, as received.
  await lucia
    .getByRole("link", { name: "Corregir lo que reporta el cliente" })
    .click();
  await expect(lucia.getByRole("heading", { level: 1 })).toHaveText(
    "Corregir lo que reporta el cliente",
  );
  const said = lucia.getByLabel("Lo que dice el cliente");
  await expect(said).toHaveValue("Chilla al frenar.");
  await said.fill("Chilla al frenar y vibra el volante.");
  await lucia.getByRole("button", { name: "Guardar corrección" }).click();
  await expect(lucia).toHaveURL(RECEPTION(id));
  await expect(
    toast(lucia, "status", "Corrección guardada.", "success"),
  ).toBeVisible();
  const first = corrections(lucia).getByRole("listitem");
  await expect(first).toHaveCount(1);
  await expect(first).toContainText("Qué reporta el cliente");
  await expect(first).toContainText("Lucía corrige, el ");
  await expect(first.getByRole("definition")).toHaveText([
    "Chilla al frenar.",
    "Chilla al frenar y vibra el volante.",
  ]);
  await expect(lucia.getByRole("region", { name: "Lo anotado" })).toContainText(
    "Chilla al frenar y vibra el volante.",
  );

  // The estimated date is no part of a correction (F2-J3): its own page, its own history, the corrections untouched.
  await expect(
    lucia.getByRole("link", { name: /^Corregir para cuándo/ }),
  ).toHaveCount(0);
  await lucia.getByRole("link", { name: "Cambiar fecha estimada" }).click();
  await expect(lucia.getByRole("heading", { level: 1 })).toHaveText(
    "Cambiar fecha estimada",
  );
  await typeEstimate(lucia, 3, "4:30 p. m.");
  await lucia.getByRole("button", { name: "Guardar fecha estimada" }).click();
  await expect(lucia).toHaveURL(RECEPTION(id));
  const estimated = new Date(`${crDayIn(3)}T16:30:00-06:00`);
  await expect(
    lucia
      .getByRole("region", { name: "Entrega" })
      .getByText(estimateShown(estimated, new Date())),
  ).toBeVisible();
  await expect(lucia.getByRole("region", { name: "Historial" })).toContainText(
    `Fecha estimada: ${estimateShown(estimated, new Date())}`,
  );
  await expect(corrections(lucia).getByRole("listitem")).toHaveCount(1);
  expect((await row(id)).promised_at).toEqual(estimated);

  // The text the customer accepted, and its version, as accepted.
  await expect(accepted(lucia)).toContainText(ACCEPTED);
  expect(await row(id)).toMatchObject({
    terms_version: "1.1",
    terms_text: ACCEPTED,
    accepted_by: "Ana Ñ Acepta",
    number: 1,
  });

  // The vehicle's and the customer's histories keep their one line, the reception received, linked; no line per correction (F2-H3).
  const owner = await as(browser, t.owner);
  await owner.goto(`/app/vehiculos/${vehicle}`);
  const history = owner.getByRole("region", { name: "Historial" });
  await expect(history).toContainText("lo recibió: recepción R-0001.");
  await expect(history).not.toContainText("corrigió");
  await history.getByRole("link", { name: "R-0001" }).click();
  await expect(owner).toHaveURL(RECEPTION(id));
  await owner.getByRole("link", { name: "Dora Ñ Daños" }).click();
  const theirs = owner.getByRole("region", { name: "Historial" });
  await expect(theirs).toContainText(
    /recibió el vehículo DÑ-\d{6}: recepción R-0001\./,
  );
  await expect(theirs).not.toContainText("corrigió");
  // Who corrected which part, and when, in Equipo's history: never what it said.
  await owner.goto("/app/ajustes/equipo");
  const record = owner.getByRole("region", { name: "Historial" });
  await expect(record).toContainText(
    /Lucía corrige corrigió la recepción R-0001 del vehículo DÑ-\d{6}: lo que dice el cliente\./,
  );
  await expect(record).toContainText(
    /Lucía corrige anotó la fecha estimada de la recepción R-0001 del vehículo DÑ-\d{6}\./,
  );
  await expect(record).not.toContainText("Chilla");
  await record.getByRole("link", { name: "R-0001" }).first().click();
  await expect(owner).toHaveURL(RECEPTION(id));
});

test("reception's day over: a correction from a page left open is refused by the server and said; then no «Corregir», the page says whom to ask, and the admin corrects", async ({
  browser,
}) => {
  const { t, id } = await received("plazo");
  const lucia = await as(browser, t.reception, { width: 1440 });
  // Left open as read: the day ends by the clock, which sends no signal, while the test moves it in the database.
  await withoutLive(lucia);
  await lucia.goto(`/app/recepciones/${id}/corregir?paso=4`);
  await lucia.getByLabel("Kilometraje", { exact: true }).fill("85000");
  await receivedYesterday(id);
  await lucia.getByRole("button", { name: "Guardar corrección" }).click();
  await expect(lucia).toHaveURL(RECEPTION(id));
  await expect(
    toast(
      lucia,
      "alert",
      "Recepción corrige solo el día en que se recibió, y ese día ya pasó: su corrección no se guardó. Pídasela a Administración o al Dueño.",
      "warning",
    ),
  ).toBeVisible();
  expect((await row(id)).odometer_km).toBe(84500);
  await expect(correctLinks(lucia)).toHaveCount(0);
  await expect(
    lucia.getByText(
      "Recepción corrige solo el día en que se recibió. Para corregirla, pídaselo a Administración o al Dueño.",
    ),
  ).toBeVisible();
  await lucia.goto(`/app/recepciones/${id}/corregir?paso=3`);
  await expect(
    lucia.getByText("Recepción corrige solo el día en que se recibió"),
  ).toBeVisible();
  await expect(
    lucia.getByRole("button", { name: "Guardar corrección" }),
  ).toHaveCount(0);

  const admin = await as(browser, t.admin);
  await admin.goto(`/app/recepciones/${id}`);
  await admin
    .getByRole("link", { name: "Corregir kilometraje y combustible" })
    .click();
  await admin.getByLabel("Kilometraje", { exact: true }).fill("85000");
  await admin.getByRole("button", { name: "Guardar corrección" }).click();
  await expect(admin).toHaveURL(RECEPTION(id));
  await expect(corrections(admin).getByRole("definition")).toHaveText([
    "84 500 km · Combustible: ½",
    "85 000 km · Combustible: ½",
  ]);
});

test("a mechanic reads it, without «Corregir» or «Anular», and their addresses say why; another shop finds nothing there", async ({
  browser,
}) => {
  const { t, id } = await received("mecanico");
  const mario = await as(browser, t.mechanic);
  await mario.goto(`/app/recepciones/${id}`);
  await expect(
    mario.getByRole("heading", { level: 1, name: "Recepción R-0001" }),
  ).toBeVisible();
  await expect(correctLinks(mario)).toHaveCount(0);
  await expect(
    mario.getByRole("link", { name: "Anular recepción" }),
  ).toHaveCount(0);
  await mario.goto(`/app/recepciones/${id}/corregir?paso=3`);
  await expect(
    mario.getByText(
      "Corregir una recepción es para Dueño, Administración y Recepción",
    ),
  ).toBeVisible();
  await mario.goto(`/app/recepciones/${id}/anular`);
  await expect(
    mario.getByText("Anular una recepción es para Dueño y Administración"),
  ).toBeVisible();
  await expect(
    mario.getByRole("button", { name: "Anular recepción" }),
  ).toHaveCount(0);

  const stranger = await team("mecanico-otro");
  const theirs = await as(browser, stranger.owner);
  for (const path of ["corregir?paso=3", "anular"]) {
    await theirs.goto(`/app/recepciones/${id}/${path}`);
    await expect(theirs.getByText("No encontramos esa página")).toBeVisible();
  }
});

test("the owner voids it by keyboard on a computer: the reason at its field, the dialog, then «Anulada» with who, when and why; its number kept, the next one the next; the histories", async ({
  browser,
}) => {
  const { t, id, vehicle } = await received("anula");
  const owner = await as(browser, t.owner, { width: 1440 });
  await owner.goto(`/app/recepciones/${id}`);
  await owner.getByRole("link", { name: "Anular recepción" }).focus();
  await owner.keyboard.press("Enter");
  await expect(owner.getByRole("heading", { level: 1 })).toHaveText(
    "Anular la recepción R-0001",
  );
  const reason = owner.getByLabel("Por qué la anula");
  await reason.focus();
  await owner.keyboard.type("   ");
  await owner.keyboard.press("Tab");
  await owner.keyboard.press("Enter");
  await expect(reason).toHaveAccessibleDescription(
    /^Escriba por qué la anula\./,
  );
  await expect(owner.getByRole("dialog")).toHaveCount(0);
  await reason.fill("Se recibió dos veces el mismo vehículo.");
  await owner.keyboard.press("Tab");
  await expect(
    owner.getByRole("button", { name: "Anular recepción" }),
  ).toBeFocused();
  await owner.keyboard.press("Enter");
  const dialog = owner.getByRole("dialog", {
    name: "¿Anular la recepción R-0001?",
  });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Cancelar" })).toBeFocused();
  await owner.keyboard.press("Tab");
  await expect(
    dialog.getByRole("button", { name: "Sí, anular" }),
  ).toBeFocused();
  await owner.keyboard.press("Enter");
  await expect(owner).toHaveURL(RECEPTION(id));
  await expect(
    toast(owner, "status", "Recepción anulada.", "success"),
  ).toBeVisible();
  await expect(
    owner.getByRole("heading", { level: 1, name: "Recepción R-0001 Anulada" }),
  ).toBeVisible();
  const notice = owner.locator('[data-notice="danger"]');
  await expect(notice).toContainText(/La anuló Dueña anula el \d+ de /);
  await expect(notice).toContainText(
    "Motivo: Se recibió dos veces el mismo vehículo.",
  );
  await expect(correctLinks(owner)).toHaveCount(0);
  await expect(
    owner.getByRole("link", { name: "Anular recepción" }),
  ).toHaveCount(0);
  await expect(accepted(owner)).toContainText(ACCEPTED);
  expect(await row(id)).toMatchObject({ status: "voided", number: 1 });

  // The number stays this one's: the next reception takes the next.
  const next = await draft(t);
  await receiveAsOwner(db, "id = $1", [next.id], { set: "damages = '[]'" });
  await owner.goto(`/app/recepciones/${next.id}`);
  await expect(
    owner.getByRole("heading", { level: 1, name: "Recepción R-0002" }),
  ).toBeVisible();

  // The vehicle's and the customer's histories: the received line, marked «Anulada», still linked; no line of its own (F2-H3).
  await owner.goto(`/app/vehiculos/${vehicle}`);
  for (const where of ["vehicle", "customer"]) {
    if (where === "customer")
      await owner.getByRole("link", { name: "Dora Ñ Daños" }).first().click();
    const history = owner.getByRole("region", { name: "Historial" });
    const line = history
      .getByRole("listitem")
      .filter({ hasText: "recepción R-0001" });
    await expect(line).toHaveCount(1);
    await expect(line).toContainText("Anulada");
    await expect(line.getByRole("link", { name: "R-0001" })).toHaveAttribute(
      "href",
      `/app/recepciones/${id}`,
    );
    await expect(history).not.toContainText("anuló");
  }
  // Who voided it and when, in Equipo's history: never why.
  await owner.goto("/app/ajustes/equipo");
  const record = owner.getByRole("region", { name: "Historial" });
  await expect(record).toContainText(
    /Dueña anula anuló la recepción R-0001 del vehículo DÑ-\d{6}\./,
  );
  await expect(record).not.toContainText("dos veces");
});

test("an erased customer's reception is not voided: a page left open is refused and lands on the reception, said; then «Anular» is gone and its address says why (F2-H3)", async ({
  browser,
}) => {
  const { t, id } = await received("anula-borrado");
  const owner = await as(browser, t.owner);
  await owner.goto(`/app/recepciones/${id}/anular`);
  await owner.getByLabel("Por qué la anula").fill("Se recibió por error.");
  // Erased while the page stays open (the screen to erase comes in F2-K).
  await written(
    t.owner,
    "UPDATE customers SET erased_at = now() WHERE id = (SELECT customer_id FROM receptions WHERE id = $1) RETURNING id",
    [id],
  );
  await owner.getByRole("button", { name: "Anular recepción" }).click();
  await owner
    .getByRole("dialog")
    .getByRole("button", { name: "Sí, anular" })
    .click();
  await expect(owner).toHaveURL(RECEPTION(id));
  await expect(
    toast(
      owner,
      "alert",
      "Los datos del cliente de esta recepción se borraron: ya no se anula.",
      "warning",
    ),
  ).toBeVisible();
  expect(await row(id)).toMatchObject({
    status: "received",
    void_reason: null,
    voided_at: null,
  });
  await expect(
    owner.getByRole("link", { name: "Anular recepción" }),
  ).toHaveCount(0);
  // Its address in a page of its own: the one that landed still catches up live, and WebKit takes its refresh for a navigation.
  const again = await owner.context().newPage();
  await again.goto(`/app/recepciones/${id}/anular`);
  await expect(
    again.getByText("Los datos de su cliente se borraron"),
  ).toBeVisible();
  await expect(again.getByLabel("Por qué la anula")).toHaveCount(0);
});

test("an erased customer's reception keeps what was reported and who accepted for the owner, until the day it says; reception sees neither (F2-I, R16)", async ({
  browser,
}) => {
  const { t, id } = await received("respaldo");
  // The screen to erase comes in F2-K.
  await written(
    t.owner,
    "UPDATE customers SET erased_at = now() WHERE id = (SELECT customer_id FROM receptions WHERE id = $1) RETURNING id",
    [id],
  );
  const until = new Date((await row(id)).received_at);
  until.setUTCFullYear(until.getUTCFullYear() + 1);
  const owner = await as(browser, t.owner);
  await owner.goto(`/app/recepciones/${id}`);
  await expect(owner.getByText("Respaldo de esta recepción")).toBeVisible();
  await expect(
    owner.getByText(
      `Los datos del cliente se borraron. Lo que reportó, las notas, quién aceptó y las fotos se guardan como respaldo hasta el ${dayShown(crDay(until))}, y solo los ven el Dueño y Administración.`,
    ),
  ).toBeVisible();
  await expect(owner.getByText("Chilla al frenar.")).toBeVisible();
  await expect(
    owner.getByText(/^Ana Ñ Acepta aceptó en el mostrador/),
  ).toBeVisible();
  await expect(owner.getByText("Cliente borrado").first()).toBeVisible();
  const desk = await as(browser, t.reception);
  await desk.goto(`/app/recepciones/${id}`);
  await expect(desk.getByText("Cliente borrado").first()).toBeVisible();
  await expect(
    desk.getByText(/^El cliente aceptó en el mostrador/),
  ).toBeVisible();
  await expect(desk.getByText("Chilla al frenar.")).toHaveCount(0);
  await expect(desk.getByText("Ana Ñ Acepta")).toHaveCount(0);
  await expect(desk.getByText("Respaldo de esta recepción")).toHaveCount(0);
});

test("without scripts: a correction refused at its field then saved, and a voiding, through the pages' own forms", async ({
  browser,
}) => {
  const { t, id } = await received("sin-scripts");
  const owner = await as(browser, t.owner, { scripts: false });
  await owner.goto(`/app/recepciones/${id}`);
  await owner
    .getByRole("link", { name: "Corregir kilometraje y combustible" })
    .click();
  const km = owner.getByLabel("Kilometraje", { exact: true });
  await km.fill("3000000");
  await owner.getByRole("button", { name: "Guardar corrección" }).click();
  await expect(owner).toHaveURL(
    new RegExp(`/app/recepciones/${id}/corregir\\?paso=4&respuesta=[\\w-]+$`),
  );
  // Carried before the scripts, a refusal brings its words and what was sent (docs/forms.md).
  await expect(km).toHaveAttribute("aria-invalid", "true");
  await expect(km).toHaveValue(/^3\D?000\D?000$/);
  expect((await row(id)).odometer_km).toBe(84500);
  await km.fill("85000");
  await owner.getByRole("button", { name: "Guardar corrección" }).click();
  await expect(owner).toHaveURL(RECEPTION(id, "recepcion-corregida"));
  await expect(corrections(owner).getByRole("definition")).toHaveText([
    "84 500 km · Combustible: ½",
    "85 000 km · Combustible: ½",
  ]);

  await owner.getByRole("link", { name: "Anular recepción" }).click();
  await owner.getByLabel("Por qué la anula").fill("Se recibió por error.");
  await owner.getByRole("button", { name: "Anular recepción" }).click();
  await expect(owner).toHaveURL(RECEPTION(id, "recepcion-anulada"));
  await expect(owner.getByText("Esta recepción está anulada")).toBeVisible();
  expect((await row(id)).status).toBe("voided");
});

// A refusal shows what was sent, cleared values included, never the saved ones (docs/forms.md).
for (const scripts of [true, false])
  test(`a correction's mileage removed and its level cleared: refused at both fields, both shown empty, ${scripts ? "with" : "without"} scripts`, async ({
    browser,
  }) => {
    const { t, id } = await received(scripts ? "vacia" : "vaciasin");
    const owner = await as(browser, t.owner, { scripts });
    await owner.goto(`/app/recepciones/${id}`);
    await owner
      .getByRole("link", { name: "Corregir kilometraje y combustible" })
      .click();
    const km = owner.getByRole("textbox", { name: "Kilometraje", exact: true });
    const half = owner.getByRole("radio", { name: "Medio", exact: true });
    await expect(km).toHaveValue(/^84\D?500$/);
    await expect(half).toBeChecked();
    await km.fill("");
    if (scripts)
      await owner.getByRole("button", { name: "Quitar el nivel" }).click();
    else await owner.getByRole("radio", { name: "Sin nivel" }).check();
    await owner.getByRole("button", { name: "Guardar corrección" }).click();
    await expect(km).toHaveAccessibleDescription(/^Escriba el kilometraje/);
    await expect(
      owner.getByRole("group", { name: "Combustible" }),
    ).toHaveAccessibleDescription(/^Elija cuánto combustible tiene/);
    await expect(km).toHaveValue("");
    await expect(half).not.toBeChecked();
    expect(await row(id)).toMatchObject({ odometer_km: 84500, fuel: 2 });
  });
