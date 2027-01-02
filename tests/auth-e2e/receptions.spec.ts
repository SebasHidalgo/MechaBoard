import type { Browser, BrowserContext, Page } from "@playwright/test";
import pg from "pg";
import { dayShown } from "../../src/lib/calendar";
import { createAccount, named, signIn } from "../support/auth";
import { withoutLive } from "../support/live";
import { crDayIn, dateField, timeField } from "../support/pickers";
import { shots } from "../support/shots";
import { shopWithOwner } from "../support/shops";
import { expect, test } from "../support/test";
import { toast } from "../support/toasts";
import { delivered } from "../support/delivered";
import { receiveAsOwner } from "../support/received";
import { chipOf } from "../support/damages";
import { mobile, stamp } from "../support/unique";

// Receiving a vehicle (F2-F, F2-F4; docs/f2.md, R8): one page, the plate as step 1, steps saved on the server, each role, no scripts.
const NO_SCRIPTS = "**/_next/static/chunks/**/*.js";
const db = new pg.Pool({ connectionString: process.env.DIRECT_URL });
test.afterAll(() => db.end());

const shown = (d: string) => `${d.slice(0, 4)}-${d.slice(4)}`;
const STEP = (n: number) =>
  new RegExp(
    `/app/recibir\\?recepcion=([0-9a-f-]{36})&paso=${n}(&aviso=[\\w-]+)?$`,
  );
// A received reception's page (F2-H), with its toast's code.
const RECEIVED = /\/app\/recepciones\/([0-9a-f-]{36})(\?aviso=[\w-]+)?$/;

type Person = { email: string; id: string };
async function person(tag: string, name: string): Promise<Person> {
  const email = `rec-${tag}+${stamp()}@mechaboard.test`;
  await createAccount(email);
  await named(email, name);
  const { rows } = await db.query<{ id: string }>(
    "SELECT id FROM auth.users WHERE email = lower($1)",
    [email],
  );
  return { email, id: rows[0].id };
}

// A shop with its owner, reception and mechanic, written directly: the screens are what is tested.
async function team(label: string) {
  const owner = await person(`${label}-d`, `Dueña ${label}`);
  const reception = await person(`${label}-r`, `Recepción ${label}`);
  const mechanic = await person(`${label}-m`, `Mecánico ${label}`);
  const { id: shopId } = await shopWithOwner(owner.id, {
    name: `Taller Ñ ${label}`,
    canton: "103",
    phone: "2222-3333",
  });
  for (const [p, role] of [
    [reception, "reception"],
    [mechanic, "mechanic"],
  ] as const)
    await db.query(
      "INSERT INTO memberships (shop_id, profile_id, role) VALUES ($1, $2, $3)",
      [shopId, p.id, role],
    );
  return { shopId, owner, reception, mechanic };
}
type Team = Awaited<ReturnType<typeof team>>;

// As the database's owner, by the shop's owner (the trail's actor).
async function written(t: Team, sql: string, params: unknown[]) {
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT set_config('app.profile_id', $1, true)", [
      t.owner.id,
    ]);
    const { rows } = await client.query<{ id: string }>(sql, params);
    await client.query("COMMIT");
    return rows[0].id;
  } catch (e) {
    await client.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}
const customer = (t: Team, name: string, phone = mobile()) =>
  written(
    t,
    `INSERT INTO customers (shop_id, kind, name, phone)
     VALUES ($1, 'person', $2, $3) RETURNING id`,
    [t.shopId, name, `+506${phone}`],
  );
// A Toyota Rush 2020, red.
const vehicle = (t: Team, customerId: string, plate: string) =>
  written(
    t,
    `INSERT INTO vehicles (shop_id, customer_id, plate, type, make_id, model_id, year, color)
     VALUES ($1, $2, $3, 'suv', 'toyota', 'toyota-rush', 2020, 'red') RETURNING id`,
    [t.shopId, customerId, plate],
  );
// A visit before, received as F2-H will and delivered: its report and its reading.
async function visited(t: Team, vehicleId: string) {
  const id = await written(
    t,
    `INSERT INTO receptions (shop_id, vehicle_id, reported, odometer_km, fuel)
     VALUES ($1, $2, 'Cambio de aceite.', 52000, 2) RETURNING id`,
    [t.shopId, vehicleId],
  );
  await receiveAsOwner(db, "id = $1", [id], {
    set: "damages = coalesce(damages, '[]')",
    returning: "id",
  });
  await delivered({ vehicle: vehicleId });
}
const draftOf = (vehicleId: string) =>
  db
    .query(
      `SELECT id, step, brought_by_name, brought_by_phone, reported, odometer_km, fuel, damages, customer_id
       FROM receptions WHERE vehicle_id = $1 AND status = 'draft'`,
      [vehicleId],
    )
    .then((r) => r.rows[0]);

// Each person in a context of their own, closed after the test, pass or fail.
const opened: BrowserContext[] = [];
test.afterEach(async () => {
  await Promise.all(opened.splice(0).map((c) => c.close()));
});
async function as(browser: Browser, who: Person) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
  });
  opened.push(context);
  const page = await context.newPage();
  await signIn(page, who.email);
  return page;
}

const search = (page: Page) =>
  page.getByRole("searchbox", { name: "Placa del vehículo" });
// The step's title; the page's own, «Recibir un vehículo», is the h1.
const heading = (page: Page, name: string | RegExp) =>
  page.getByRole("heading", { level: 2, name });
const next = (page: Page) =>
  page.getByRole("button", { name: "Seguir", exact: true }).click();
// «En curso» is on Inicio (F2-F4).
const inProgress = (page: Page) =>
  page.getByRole("region", { name: "En curso" });
const counted = (page: Page, text: string) =>
  page.getByText(text, { exact: true }).filter({ visible: true });

test("a known plate, from the search to receiving it, on a phone", async ({
  page,
}) => {
  const t = await team("conocida");
  const marta = await customer(t, "Marta Ñ Conocida");
  const car = await vehicle(t, marta, "BÑT482");
  await visited(t, car);
  await signIn(page, t.reception.email);
  await expect(inProgress(page)).toContainText("Ninguna.");
  await page.getByRole("link", { name: "Recibir" }).first().click();

  // One page, the plate its step 1: the tab bar gives the screen to the steps.
  await expect(page).toHaveURL(/\/app\/recibir$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "Recibir un vehículo" }),
  ).toHaveCount(1);
  await expect(heading(page, "Placa")).toBeVisible();
  await expect(counted(page, "Paso 1 de 8")).toHaveCount(1);
  await expect(search(page)).toBeFocused();
  await expect(page.locator("[data-tab-bar]")).toHaveCount(0);
  await shots(page, "recibir-placa");

  // Typed as it comes: lower case, a space for the hyphen.
  await search(page).fill("bñt 482");
  const match = page.getByRole("region", { name: "¿Es este?" });
  await expect(match).toContainText("Marta Ñ Conocida");
  await expect(match).toContainText("52 000 km");
  await shots(page, "recibir-encontrado");
  await page.getByRole("button", { name: "Sí, es este" }).click();

  // Step 2: the owner, and who brings it.
  await expect(page).toHaveURL(STEP(2));
  await expect(heading(page, "Cliente")).toBeVisible();
  await expect(counted(page, "Paso 2 de 8")).toHaveCount(1);
  await expect(page.getByRole("region", { name: "Dueño" })).toContainText(
    "Marta Ñ Conocida",
  );
  const brought = page.getByRole("switch", { name: /^Lo trae otra persona/ });
  await expect(brought).not.toBeChecked();
  await expect(
    page.getByRole("textbox", { name: "Nombre de quien lo trae" }),
  ).toBeHidden();
  await page.getByText("Lo trae otra persona").click();
  await expect(brought).toBeChecked();
  await page
    .getByRole("textbox", { name: "Nombre de quien lo trae" })
    .fill("Beto Ñ Trae");
  const beto = mobile();
  await page
    .getByRole("textbox", { name: "Su teléfono" })
    .pressSequentially(beto);
  await expect(page.getByRole("textbox", { name: "Su teléfono" })).toHaveValue(
    shown(beto),
  );
  await shots(page, "recibir-cliente");
  await next(page);

  // Step 3: a shortcut writes for the person; the last visit's words below.
  await expect(page).toHaveURL(STEP(3));
  // The step's title takes the focus, as the page itself does not change (F2-F4).
  await expect(heading(page, "Qué reporta el cliente")).toBeFocused();
  await expect(page.getByText(/«Cambio de aceite\.»/)).toBeVisible();
  const words = page.getByRole("textbox", { name: "Lo que dice el cliente" });
  await page.getByRole("button", { name: "Frenos" }).click();
  await expect(page.getByRole("button", { name: "Frenos" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(words).toHaveValue("Frenos.");
  await words.press("End");
  await words.pressSequentially(" Chilla al frenar.");
  await shots(page, "recibir-reporte");
  await next(page);

  // Step 4: a reading far past the last one, or under it, warns, and lets it through.
  await expect(page).toHaveURL(STEP(4));
  await expect(page.getByText(/^Última vez: 52 000 km/)).toBeVisible();
  const km = page.getByRole("textbox", { name: "Kilometraje" });
  await km.pressSequentially("152000");
  await expect(
    page.getByRole("status").filter({ hasText: "más que la última vez" }),
  ).toContainText("Son 100 000 km más que la última vez.");
  await km.clear();
  await km.pressSequentially("48000");
  await expect(km).toHaveValue("48 000");
  await expect(
    page.getByRole("status").filter({ hasText: "Es menos que la última vez" }),
  ).toContainText("Es menos que la última vez (52 000 km).");
  await page.getByText("½", { exact: true }).click();
  await expect(page.getByRole("radio", { name: "Medio" })).toBeChecked();
  await shots(page, "recibir-kilometraje");
  await next(page);

  // Step 5: none to mark, in one tap (its own spec marks them: damages.spec.ts).
  await expect(page).toHaveURL(STEP(5));
  await expect(heading(page, "Daños visibles")).toBeFocused();
  await expect(counted(page, "Paso 5 de 8")).toHaveCount(1);
  await chipOf(page, "Sin daños visibles").click();
  await next(page);

  // Step 6: «No deja nada», required now, and on (its own spec fills it: belongings.spec.ts).
  await expect(page).toHaveURL(STEP(6));
  await expect(heading(page, "Pertenencias")).toBeFocused();
  await expect(counted(page, "Paso 6 de 8")).toHaveCount(1);
  await chipOf(page, "No deja nada").click();
  await next(page);

  // Step 7: «No se pudieron tomar fotos», and why (its own spec takes them: photos.spec.ts).
  await expect(page).toHaveURL(STEP(7));
  await expect(heading(page, "Fotos")).toBeFocused();
  await expect(counted(page, "Paso 7 de 8")).toHaveCount(1);
  await chipOf(page, "No se pudieron tomar fotos").click();
  await page
    .getByRole("textbox", { name: "Por qué no se pudieron tomar" })
    .fill("Llegó de noche.");
  await next(page);

  // Step 8, the last: what was recorded, each with «Cambiar», then the acceptance; no date (F2-J3).
  await expect(page).toHaveURL(STEP(8));
  await expect(heading(page, "Revisión y aceptación")).toBeFocused();
  await expect(page.getByRole("textbox", { name: "Fecha" })).toHaveCount(0);
  await expect(counted(page, "Paso 8 de 8")).toHaveCount(1);
  await expect(
    page.getByText("El kilometraje es menor que la última vez"),
  ).toBeVisible();
  for (const text of [
    "Marta Ñ Conocida · Lo trae Beto Ñ Trae",
    "Frenos. Chilla al frenar.",
    "48 000 km · Combustible: ½",
    "Sin daños visibles",
    "No deja nada",
    "No se pudieron tomar fotos: Llegó de noche.",
  ])
    await expect(
      page.getByRole("definition").filter({ hasText: text }),
    ).toHaveCount(1);
  await shots(page, "recibir-entrega");
  expect(await draftOf(car)).toMatchObject({
    step: 7,
    damages: [],
    customer_id: marta,
    brought_by_name: "Beto Ñ Trae",
    brought_by_phone: `+506${beto}`,
    reported: "Frenos. Chilla al frenar.",
    odometer_km: 48000,
    fuel: 2,
  });

  // Left here, it waits in «En curso», on Inicio, at its last step.
  await page.getByRole("link", { name: "Salir" }).click();
  await expect(page).toHaveURL(/\/app$/);
  await expect(inProgress(page)).toContainText("BÑT-482");
  await expect(inProgress(page)).toContainText(
    "Sigue en: Revisión y aceptación",
  );
  await shots(page, "recibir-en-curso");
  await inProgress(page)
    .getByRole("link", { name: /BÑT-482/ })
    .click();
  await expect(page).toHaveURL(STEP(8));

  // The customer is here unless told; the box unticked: said at its place, nothing received.
  await expect(
    page.getByRole("radio", { name: "El cliente está aquí: acepta ahora" }),
  ).toBeChecked();
  const receive = page.getByRole("button", { name: "Recibir" });
  await receive.click();
  const agreed = page.getByRole("checkbox", {
    name: "El cliente revisó y está de acuerdo",
  });
  await expect(agreed).toHaveAccessibleDescription(
    /^Marque que el cliente revisó y está de acuerdo\. El cliente revisó lo que Taller Ñ conocida anotó /,
  );
  expect((await draftOf(car)).step).toBe(7);

  // The box, and who accepts: the owner unless another is chosen.
  await page
    .getByText("El cliente revisó y está de acuerdo", { exact: true })
    .click();
  await expect(agreed).toBeChecked();
  const who = page.getByRole("textbox", { name: "Nombre de quien acepta" });
  await expect(who).toHaveValue("Marta Ñ Conocida");
  await page.getByRole("button", { name: "Beto Ñ Trae" }).click();
  await expect(who).toHaveValue("Beto Ñ Trae");
  await shots(page, "recibir-aceptacion");
  await receive.click();

  // Received: its own page, read only, with its number; «En curso» has it no more.
  await expect(page).toHaveURL(RECEIVED);
  await expect(
    toast(page, "status", "Recepción lista: el vehículo quedó recibido."),
  ).toBeVisible();
  const { rows } = await db.query(
    "SELECT id, number, status, accepted_by, promised_at FROM receptions WHERE vehicle_id = $1 AND status = 'received' ORDER BY number DESC LIMIT 1",
    [car],
  );
  const number = `R-${String(rows[0].number).padStart(4, "0")}`;
  await expect(
    page.getByRole("heading", { level: 1, name: `Recepción ${number}` }),
  ).toBeVisible();
  // No date yet: set after the diagnosis, from here (F2-J3).
  await expect(
    page.getByText("Se la informamos después del diagnóstico."),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Poner fecha estimada" }),
  ).toBeVisible();
  expect(rows[0].promised_at).toBeNull();
  // The hour kept on one line, and a single period after «a. m.».
  await expect(
    page.getByText(
      /^Beto Ñ Trae aceptó en el mostrador, con Recepción conocida, el .+\d [ap]\. m\.$/,
    ),
  ).toBeVisible();
  await expect(page.getByText(/^Recibida el .+\d [ap]\. m\.$/)).toBeVisible();
  for (const text of [
    "Frenos. Chilla al frenar.",
    "48 000 km · Combustible: ½",
  ])
    await expect(
      page.getByRole("definition").filter({ hasText: text }),
    ).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Recibir" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: /^Cambiar/ })).toHaveCount(0);
  await shots(page, "recepcion-recibida");
  await page.getByRole("link", { name: "Pizarra" }).first().click();
  await expect(inProgress(page)).toContainText("Ninguna.");
});

test("an unknown plate: «Dueño» in the vehicle's form; «Cliente nuevo» in place, cancelled, then saved, and nothing typed is lost", async ({
  page,
}) => {
  const t = await team("nueva");
  await signIn(page, t.reception.email);
  await page.goto("/app/recibir");
  await search(page).fill("cl 248133");
  const fresh = page.getByRole("region", { name: "CL-248133 es nuevo aquí" });
  await expect(fresh).toBeVisible();
  await shots(page, "recibir-nueva");
  await page.getByRole("link", { name: "Agregar vehículo" }).click();

  // Still step 1, on the same page: the plate as searched, filled in and enabled (F2-F4); the type a select of its own.
  await expect(page).toHaveURL(/\/app\/recibir\?placa=CL248133&agregar=1$/);
  await expect(heading(page, "CL-248133 es nuevo aquí")).toBeVisible();
  await expect(counted(page, "Paso 1 de 8")).toHaveCount(1);
  const plate = page.getByRole("textbox", { name: "Placa", exact: true });
  await expect(plate).toBeEnabled();
  await expect(plate).toHaveValue("CL-248133");
  const kind = page
    .getByRole("combobox", { name: "Tipo de vehículo" })
    .and(page.locator(":not(select)"));
  await kind.click();
  const list = page.getByRole("listbox", { name: "Tipo de vehículo" });
  await expect(list.getByRole("group", { name: "Según la placa" })).toHaveCount(
    0,
  );
  await list.getByRole("option", { name: "Pickup" }).click();
  await expect(plate).toHaveValue("CL-248133");
  const year = page.getByRole("textbox", { name: /^Año/ });
  await year.fill("2021");

  // «Dueño»: nobody with what was typed, so «Cliente nuevo», which opens in place.
  const owner = page.getByRole("region", { name: "Dueño" });
  const find = owner.getByRole("searchbox", { name: "Buscar al dueño" });
  await find.fill("rosa");
  await expect(owner.getByRole("status")).toHaveText("Nadie con «rosa».");
  await shots(page, "recibir-dueno-nadie");
  await owner.getByRole("button", { name: "Cliente nuevo" }).click();
  await expect(
    page.getByRole("heading", { name: "Cliente nuevo" }),
  ).toBeFocused();
  await expect(page).toHaveURL(/[?&]nuevo=1/);
  await expect(page.getByRole("region", { name: "Vehículo" })).toBeHidden();
  const name = page.getByRole("textbox", {
    name: "Nombre completo",
    exact: true,
  });
  // What was searched is clearly a name: it starts the form.
  await expect(name).toHaveValue("rosa");
  await shots(page, "recibir-dueno-nuevo");

  // Cancelled: the search as it was, the vehicle as typed.
  await page.getByRole("button", { name: "Cancelar" }).click();
  await expect(find).toBeFocused();
  await expect(find).toHaveValue("rosa");
  await expect(owner.getByRole("status")).toHaveText("Nadie con «rosa».");
  await expect(kind).toHaveText("Pickup");
  await expect(year).toHaveValue("2021");

  // Saved: back with the new customer chosen, and nothing else changed.
  await owner.getByRole("button", { name: "Cliente nuevo" }).click();
  await name.fill("Rosa Ñ Nueva");
  await page
    .getByRole("textbox", { name: "Teléfono", exact: true })
    .fill(shown(mobile()));
  await page.getByRole("button", { name: "Guardar cliente" }).click();
  await expect(toast(page, "status", "Cliente agregado.")).toBeVisible();
  await expect(
    owner.getByRole("group", { name: /Rosa Ñ Nueva/ }),
  ).toBeFocused();
  await expect(page).toHaveURL(/[?&]cliente=[0-9a-f-]{36}/);
  await expect(kind).toHaveText("Pickup");
  await expect(year).toHaveValue("2021");
  await expect(plate).toHaveValue("CL-248133");
  await shots(page, "recibir-dueno-elegido");
  await page.getByRole("button", { name: "Guardar y seguir" }).click();

  // Saved together with its draft: the reception goes on at step 2, which knows the owner.
  await expect(page).toHaveURL(STEP(2));
  await expect(page.getByRole("region", { name: "Dueño" })).toContainText(
    "Rosa Ñ Nueva",
  );
  const { rows } = await db.query(
    `SELECT v.plate, v.type, v.year, c.name FROM receptions r JOIN vehicles v ON v.id = r.vehicle_id
     JOIN customers c ON c.id = r.customer_id WHERE r.shop_id = $1 AND r.status = 'draft'`,
    [t.shopId],
  );
  expect(rows).toEqual([
    { plate: "CL248133", type: "pickup", year: 2021, name: "Rosa Ñ Nueva" },
  ]);
});

// The prototype's «Sin placa / extranjera» in reception: a search that is no plate adds the vehicle by how it is known (R5, F2-F4).
test("a search that is no plate: «Agregarlo sin placa» opens the vehicle without a plate, known by what was typed", async ({
  page,
}) => {
  const t = await team("libre");
  await customer(t, "Sara Ñ Libre");
  await signIn(page, t.reception.email);
  await page.goto("/app/recibir");
  await search(page).fill("temporal 4821");
  await expect(page.getByText("Nada con «temporal 4821»")).toBeVisible();
  await page.getByRole("link", { name: "Agregarlo sin placa" }).click();
  await expect(page).toHaveURL(/\/app\/recibir\?placa=TEMPORAL4821&agregar=1$/);
  await expect(heading(page, "TEMPORAL4821 es nuevo aquí")).toBeVisible();
  await expect(
    page.getByRole("checkbox", { name: "Sin placa / extranjera" }),
  ).toBeChecked();
  await expect(
    page.getByRole("textbox", { name: "Identificación del vehículo" }),
  ).toHaveValue("TEMPORAL4821");
  await pickType(page, /^Pickup/);
  const owner = page.getByRole("region", { name: "Dueño" });
  await owner.getByRole("searchbox", { name: "Buscar al dueño" }).fill("sara");
  await owner.getByRole("button", { name: /Sara Ñ Libre/ }).click();
  await page.getByRole("button", { name: "Guardar y seguir" }).click();
  await expect(page).toHaveURL(STEP(2));
  const { rows } = await db.query(
    "SELECT v.plate, v.no_plate FROM receptions r JOIN vehicles v ON v.id = r.vehicle_id WHERE r.shop_id = $1 AND r.status = 'draft'",
    [t.shopId],
  );
  expect(rows).toEqual([{ plate: "TEMPORAL4821", no_plate: true }]);
});

const plateField = (page: Page) =>
  page.getByRole("textbox", { name: "Placa", exact: true });
// A type from the list, behind «Más tipos» when it is not among the common ones.
async function pickType(page: Page, name: RegExp) {
  await page
    .getByRole("combobox", { name: "Tipo de vehículo" })
    .and(page.locator(":not(select)"))
    .click();
  const list = page.getByRole("listbox", { name: "Tipo de vehículo" });
  await expect(list).toBeVisible();
  const wanted = list.getByRole("option", { name }).first();
  if (!(await wanted.isVisible()))
    await list.getByRole("option", { name: "Más tipos" }).click();
  await wanted.click();
}

test("from «Recibir», an unknown plate comes filled in as searched, and no type moves it, through a reload and «Cliente nuevo»", async ({
  page,
}) => {
  const t = await team("llena");
  await signIn(page, t.reception.email);
  const plate = plateField(page);

  // Searched any way, normalized: enabled from the start, with what to write and its example.
  await page.goto("/app/recibir");
  await search(page).fill("mot 123456");
  await expect(
    page.getByRole("region", { name: /es nuevo aquí$/ }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Agregar vehículo" }).click();
  await expect(plate).toBeEnabled();
  await expect(plate).toHaveValue("MOT-123456");
  await expect(plate).toHaveAccessibleDescription(
    "Escríbala completa, como está en la placa, con sus letras.",
  );
  await page.reload();
  await expect(plate).toHaveValue("MOT-123456");
  await pickType(page, /^Motocicleta/);
  await expect(plate).toHaveAttribute("placeholder", "Ej.: MOT-123456");
  await pickType(page, /^Autobús/);
  await expect(plate).toHaveValue("MOT-123456");
  await expect(plate).not.toHaveAttribute("aria-invalid", "true");
  await pickType(page, /^Motocicleta/);
  await page.waitForTimeout(400);
  await page.reload();
  await expect(plate).toHaveValue("MOT-123456");

  // «Cliente nuevo» and back, cancelled and then saved: the plate as it was.
  const owner = page.getByRole("region", { name: "Dueño" });
  await owner
    .getByRole("searchbox", { name: "Buscar al dueño" })
    .fill("Marta Ñ Llena");
  await owner.getByRole("button", { name: "Cliente nuevo" }).click();
  await page.getByRole("button", { name: "Cancelar" }).click();
  await expect(plate).toHaveValue("MOT-123456");
  await owner.getByRole("button", { name: "Cliente nuevo" }).click();
  await page
    .getByRole("textbox", { name: "Teléfono", exact: true })
    .fill(shown(mobile()));
  await page.getByRole("button", { name: "Guardar cliente" }).click();
  await expect(toast(page, "status", "Cliente agregado.")).toBeVisible();
  await expect(page).toHaveURL(/[?&]cliente=[0-9a-f-]{36}/);
  await expect(plate).toHaveValue("MOT-123456");
  await page.getByRole("button", { name: "Guardar y seguir" }).click();
  await expect(page).toHaveURL(STEP(2));
  const { rows } = await db.query(
    "SELECT plate, type FROM vehicles WHERE shop_id = $1",
    [t.shopId],
  );
  expect(rows).toEqual([{ plate: "MOT123456", type: "motorcycle" }]);
});

// F2-J5, `main`'s red run after #69: the search waits 200 ms after the last key, held here by the clock.
test("«Cliente nuevo» or a choice right after typing, before the search goes: the name as typed, and no late search moves the address", async ({
  page,
}) => {
  const t = await team("pausa");
  const luis = await customer(t, "Luis Ñ Pausa");
  await signIn(page, t.reception.email);
  await page.clock.install();
  await page.goto("/app/recibir?placa=BÑT654&agregar=1");
  const owner = page.getByRole("region", { name: "Dueño" });
  const find = owner.getByRole("searchbox", { name: "Buscar al dueño" });
  await find.fill("luis");
  const row = owner.getByRole("button", { name: /Luis Ñ Pausa/ });
  await expect(row).toBeVisible();
  await page.clock.pauseAt(new Date(Date.now() + 60_000));

  await find.fill("Marta Ñ Pausa");
  await owner.getByRole("button", { name: "Cliente nuevo" }).click();
  await expect(
    page.getByRole("textbox", { name: "Nombre completo", exact: true }),
  ).toHaveValue("Marta Ñ Pausa");
  const address = () => Object.fromEntries(new URL(page.url()).searchParams);
  const adding = {
    placa: "BÑT654",
    agregar: "1",
    nuevo: "1",
    q: "Marta Ñ Pausa",
  };
  await expect.poll(address).toEqual(adding);
  await page.clock.runFor(1_000);
  expect(address()).toEqual(adding);

  // Back at the list, a row chosen within the pause: the address keeps the choice.
  await page.getByRole("button", { name: "Cancelar" }).click();
  await find.fill("luis");
  await page.clock.runFor(1_000);
  await expect(row).toBeVisible();
  await find.fill("luis ñ");
  await row.click();
  const chosen = { placa: "BÑT654", agregar: "1", cliente: luis };
  await expect.poll(address).toEqual(chosen);
  await page.clock.runFor(1_000);
  expect(address()).toEqual(chosen);
});

test("«Usar ese cliente» in place, for one deleted meanwhile: the new customer's form stays as typed, and says why", async ({
  page,
}) => {
  const t = await team("usado");
  const phone = mobile();
  const olga = await customer(t, "Olga Ñ Repetida", phone);
  await signIn(page, t.reception.email);
  await page.goto("/app/recibir?placa=BÑT321&agregar=1");
  const owner = page.getByRole("region", { name: "Dueño" });
  await owner
    .getByRole("searchbox", { name: "Buscar al dueño" })
    .fill("zz nadie");
  await expect(owner.getByRole("status")).toHaveText("Nadie con «zz nadie».");
  await owner.getByRole("button", { name: "Cliente nuevo" }).click();
  const name = page.getByRole("textbox", {
    name: "Nombre completo",
    exact: true,
  });
  await name.fill("Olga Ñ Otra");
  await page
    .getByRole("textbox", { name: "Teléfono", exact: true })
    .fill(shown(phone));
  const use = page.getByRole("button", { name: "Usar ese cliente" });
  await expect(use).toBeVisible();
  // With no connection first: what it said goes with the next answer.
  const lost = toast(page, "alert", /^No hay conexión/);
  await page.context().setOffline(true);
  await use.click();
  await expect(lost).toBeVisible();
  await page.context().setOffline(false);
  // Another person deletes her meanwhile: this page cannot know until it asks.
  await db.query("DELETE FROM customers WHERE id = $1", [olga]);
  await use.click();
  await expect(
    toast(page, "alert", "Ese cliente ya no está en el taller.", "warning"),
  ).toBeVisible();
  await expect(lost).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: "Cliente nuevo" }),
  ).toBeVisible();
  await expect(name).toHaveValue("Olga Ñ Otra");
});

test("an unknown plate's owner among many: the list scrolls in its place, «Cliente nuevo» stays below it; chosen, changed and chosen again", async ({
  page,
}) => {
  const t = await team("muchos");
  for (let i = 1; i <= 25; i++)
    await customer(t, `Mora Ñ ${String(i).padStart(2, "0")}`);
  await signIn(page, t.reception.email);
  await page.goto("/app/recibir?placa=BTR482&agregar=1");
  const owner = page.getByRole("region", { name: "Dueño" });
  const find = owner.getByRole("searchbox", { name: "Buscar al dueño" });
  await find.fill("mora");
  await expect(owner.getByRole("status")).toHaveText(
    "20 clientes, los 20 primeros: escriba más para acotar.",
  );
  const found = owner.getByRole("list", { name: "Clientes encontrados" });
  await expect(found.getByRole("listitem")).toHaveCount(20);
  await shots(page, "recibir-dueno-muchos");

  // About five rows high, scrolling on its own; «Cliente nuevo» outside it, where it was.
  const add = owner.getByRole("button", { name: "Cliente nuevo" });
  const before = await add.boundingBox();
  const box = await found.evaluate((el) => {
    const row = el.querySelector("li")!.getBoundingClientRect().height;
    // F2-F5: the row at the bottom edge shows about half of itself, a sign that the list scrolls.
    const edge =
      el.getBoundingClientRect().top + el.clientTop + el.clientHeight;
    const cut = [...el.querySelectorAll("li")]
      .map((l) => l.getBoundingClientRect())
      .find((r) => r.top < edge && r.bottom > edge);
    const half = cut ? (edge - cut.top) / cut.height : 0;
    const top = window.scrollY;
    el.scrollTo(0, el.scrollHeight);
    const last = el.querySelector("li:last-child")!.getBoundingClientRect();
    return {
      half,
      rows: el.clientHeight / row,
      scrolls: el.scrollHeight > el.clientHeight,
      bottom: el.getBoundingClientRect().bottom,
      lastShown: last.bottom <= el.getBoundingClientRect().bottom + 1,
      moved: window.scrollY !== top,
    };
  });
  expect(box.scrolls).toBe(true);
  expect(box.half).toBeGreaterThan(0.3);
  expect(box.half).toBeLessThan(0.7);
  expect(box.rows).toBeGreaterThan(4);
  expect(box.rows).toBeLessThan(6.5);
  expect(box.moved).toBe(false);
  expect(box.lastShown).toBe(true);
  expect(await add.boundingBox()).toEqual(before);
  expect(before!.y).toBeGreaterThanOrEqual(box.bottom);
  expect(
    await found.locator("button", { hasText: "Cliente nuevo" }).count(),
  ).toBe(0);

  // Chosen, changed: the same list again, the search in hand; then another.
  await found.getByRole("button", { name: /Mora Ñ 07/ }).click();
  const card = owner.getByRole("group", { name: /Mora Ñ 07/ });
  await expect(card).toBeFocused();
  await expect(found).toBeHidden();
  await card.getByRole("button", { name: "Cambiar" }).click();
  await expect(find).toBeFocused();
  await expect(find).toHaveValue("mora");
  await expect(found.getByRole("listitem")).toHaveCount(20);
  await found.getByRole("button", { name: /Mora Ñ 12/ }).click();
  await expect(owner.getByRole("group", { name: /Mora Ñ 12/ })).toBeVisible();

  // A reload finds it as it was: the address followed the choice.
  await page.reload();
  await expect(owner.getByRole("group", { name: /Mora Ñ 12/ })).toBeVisible();
  await page
    .getByRole("combobox", { name: "Tipo de vehículo" })
    .and(page.locator(":not(select)"))
    .click();
  await page
    .getByRole("listbox", { name: "Tipo de vehículo" })
    .getByRole("option", { name: "Automóvil (sedán o hatchback)", exact: true })
    .click();
  await page.getByRole("button", { name: "Guardar y seguir" }).click();
  await expect(page).toHaveURL(STEP(2));
  await expect(page.getByRole("region", { name: "Dueño" })).toContainText(
    "Mora Ñ 12",
  );
});

test("without scripts: an unknown plate's owner, refused when missing, then searched, added and chosen through the page's own addresses", async ({
  page,
}) => {
  const t = await team("sin-placa");
  await signIn(page, t.reception.email);
  await page.route(NO_SCRIPTS, (r) => r.abort());
  await page.goto("/app/recibir");
  // The plate's face has no «Buscar»: Enter sends it.
  await expect(page.getByRole("button", { name: "Buscar" })).toHaveCount(0);
  await search(page).fill("cl 248134");
  await search(page).press("Enter");
  await expect(page).toHaveURL(/\/app\/recibir\?placa=cl\+248134$/);
  await page.getByRole("link", { name: "Agregar vehículo" }).click();
  await expect(page).toHaveURL(/\/app\/recibir\?placa=CL248134&agregar=1$/);

  // The plate is one plain field, filled with the search (F2-F3).
  await expect(
    page.getByRole("textbox", { name: "Placa", exact: true }),
  ).toHaveValue("CL-248134");
  await expect(
    page.getByRole("textbox", { name: "Placa", exact: true }),
  ).toBeEnabled();

  // No owner: said at «Dueño», nothing saved.
  await page.getByLabel("Tipo de vehículo").selectOption("pickup");
  await page.getByRole("button", { name: "Guardar y seguir" }).click();
  const owner = page.getByRole("region", { name: "Dueño" });
  const find = owner.getByRole("searchbox", { name: "Buscar al dueño" });
  await expect(find).toHaveAccessibleDescription(
    /^Elija el dueño: búsquelo, o agréguelo como cliente nuevo\./,
  );
  expect(
    (
      await db.query(
        "SELECT count(*)::int AS n FROM vehicles WHERE shop_id = $1",
        [t.shopId],
      )
    ).rows[0].n,
  ).toBe(0);

  // The search is this page's address; «Cliente nuevo» too, with the phone searched in its field.
  const phone = mobile();
  await find.fill(shown(phone));
  await owner.getByRole("button", { name: "Buscar" }).click();
  await expect(owner.getByText(`Nadie con «${shown(phone)}».`)).toBeVisible();
  await owner.getByRole("link", { name: "Cliente nuevo" }).click();
  await expect(page).toHaveURL(/[?&]nuevo=1/);
  await expect(
    page.getByRole("textbox", { name: "Teléfono", exact: true }),
  ).toHaveValue(shown(phone));
  await page
    .getByRole("textbox", { name: "Nombre completo", exact: true })
    .fill("Rosa Ñ Sin");
  await page.getByRole("button", { name: "Guardar cliente" }).click();
  await expect(page).toHaveURL(
    /\/app\/recibir\?placa=CL248134&agregar=1&cliente=[0-9a-f-]{36}&aviso=cliente-agregado$/,
  );
  await expect(owner.getByRole("group", { name: /Rosa Ñ Sin/ })).toBeVisible();
  await page.getByLabel("Tipo de vehículo").selectOption("pickup");
  await page.getByRole("button", { name: "Guardar y seguir" }).click();
  await expect(page).toHaveURL(STEP(2));
  await expect(page.getByRole("region", { name: "Dueño" })).toContainText(
    "Rosa Ñ Sin",
  );
});

test("a draft resumes after the page is closed, on another phone and by another person", async ({
  browser,
}) => {
  const t = await team("sigue");
  const luis = await customer(t, "Luis Ñ Vuelve");
  const car = await vehicle(t, luis, "BÑT483");
  const first = await as(browser, t.reception);
  await first.goto("/app/recibir?placa=BÑT-483");
  await first.getByRole("button", { name: "Sí, es este" }).click();
  await expect(first).toHaveURL(STEP(2));
  await first.getByText("Lo trae otra persona").click();
  await first
    .getByRole("textbox", { name: "Nombre de quien lo trae" })
    .fill("Ana Ñ Trae");
  await next(first);
  await expect(first).toHaveURL(STEP(3));
  await first.context().close();

  // The same person on another phone: «En curso», on Inicio, opens Recibir where it stopped.
  const again = await as(browser, t.reception);
  await again.goto("/app");
  const row = inProgress(again).getByRole("link", { name: /BÑT-483/ });
  await expect(row).toContainText("Sigue en: Qué reporta el cliente");
  await row.click();
  await expect(again).toHaveURL(STEP(3));
  await expect(heading(again, "Qué reporta el cliente")).toBeVisible();
  await again.getByRole("button", { name: "Atrás", exact: true }).click();
  await expect(again).toHaveURL(STEP(2));
  await expect(
    again.getByRole("switch", { name: /^Lo trae otra persona/ }),
  ).toBeChecked();
  await expect(
    again.getByRole("textbox", { name: "Nombre de quien lo trae" }),
  ).toHaveValue("Ana Ñ Trae");
  await again.context().close();

  // The owner, searching the plate: the open reception first, never a second one.
  const owner = await as(browser, t.owner);
  await owner.goto("/app/recibir");
  await search(owner).fill("BÑT483");
  await expect(
    owner.getByText("Ya tiene una recepción en curso"),
  ).toBeVisible();
  await expect(owner.getByText("Recepción sigue la empezó")).toBeVisible();
  await expect(owner.getByRole("button", { name: "Sí, es este" })).toHaveCount(
    0,
  );
  await shots(owner, "recibir-abierta");
  await owner.getByRole("link", { name: "Seguir con esa recepción" }).click();
  await expect(owner).toHaveURL(STEP(3));
  expect((await draftOf(car)).step).toBe(2);
});

test("a mechanic does not receive: no section, and a reception's address says so", async ({
  browser,
}) => {
  const t = await team("rol");
  const ana = await customer(t, "Ana Ñ Rol");
  const car = await vehicle(t, ana, "BÑT484");
  const draft = await written(
    t,
    "INSERT INTO receptions (shop_id, vehicle_id) VALUES ($1, $2) RETURNING id",
    [t.shopId, car],
  );
  const page = await as(browser, t.mechanic);
  await expect(page.getByRole("link", { name: "Recibir" })).toHaveCount(0);
  for (const path of [
    "/app/recibir?placa=BÑT484",
    `/app/recibir?recepcion=${draft}&paso=2`,
    `/app/recibir?recepcion=${draft}`,
    `/app/recibir?recepcion=${draft}&paso=3&conflicto=1`,
    "/app/recibir?placa=BÑT999&agregar=1",
    // The addresses before F2-F4 lead to the same page.
    `/app/recibir/${draft}/cliente`,
    "/app/recibir/nuevo/vehiculo?placa=BÑT999",
  ]) {
    await page.goto(path);
    await expect(
      page.getByText("Recibir es para Dueño, Administración y Recepción"),
    ).toBeVisible();
    await expect(page.getByText("Ana Ñ Rol")).toHaveCount(0);
    // No steps here: the tab bar stays.
    await expect(page.locator("[data-tab-bar]")).toBeVisible();
  }
  await shots(page, "recibir-mecanico");
});

test("another shop's drafts and vehicles are out of reach, even sent by hand", async ({
  browser,
}) => {
  const a = await team("isla-a");
  const b = await team("isla-b");
  const ana = await customer(a, "Ana Ñ Ajena");
  const theirs = await vehicle(a, ana, "BÑT485");
  const draft = await written(
    a,
    "INSERT INTO receptions (shop_id, vehicle_id) VALUES ($1, $2) RETURNING id",
    [a.shopId, theirs],
  );
  const luis = await customer(b, "Luis Ñ Propio");
  const ours = await vehicle(b, luis, "BÑT486");
  const page = await as(browser, b.reception);
  await page.goto(`/app/recibir?recepcion=${draft}&paso=3`);
  await expect(page).toHaveURL(/\/app\/recibir(\?aviso=recepcion-no-esta)?$/);
  await expect(
    toast(
      page,
      "alert",
      "Esa recepción ya no está: la descartaron, o pasó 7 días sin cambios.",
    ),
  ).toBeVisible();
  await expect(page.getByText("Ana Ñ Ajena")).toHaveCount(0);
  await search(page).fill("BÑT485");
  await expect(
    page.getByRole("region", { name: "BÑT-485 es nuevo aquí" }),
  ).toBeVisible();

  // This shop's «Sí, es este», sent with the other shop's vehicle: the screen cannot stop it.
  await search(page).fill("BÑT486");
  await page
    .locator("form", { has: page.getByRole("button", { name: "Sí, es este" }) })
    .evaluate((form, id) => {
      form.addEventListener("formdata", (e) =>
        (e as FormDataEvent).formData.set("vehicleId", id),
      );
    }, theirs);
  await page.getByRole("button", { name: "Sí, es este" }).click();
  await expect(
    toast(page, "alert", "Ese vehículo ya no está en el taller."),
  ).toBeVisible();
  const { rows } = await db.query(
    "SELECT shop_id, vehicle_id FROM receptions WHERE vehicle_id = ANY($1::uuid[])",
    [[theirs, ours]],
  );
  expect(rows).toEqual([{ shop_id: a.shopId, vehicle_id: theirs }]);
});

test("without scripts: the search, each step, a refusal at its field, step 8's warning, and receiving", async ({
  page,
}) => {
  const t = await team("sin");
  const marta = await customer(t, "Marta Ñ Sin Guion");
  const car = await vehicle(t, marta, "BÑT487");
  await visited(t, car);
  await signIn(page, t.reception.email);
  await page.route(NO_SCRIPTS, (r) => r.abort());

  await page.goto("/app/recibir");
  await search(page).fill("bñt 487");
  await search(page).press("Enter");
  await expect(page).toHaveURL(/\/app\/recibir\?placa=/);
  await page.getByRole("button", { name: "Sí, es este" }).click();
  await expect(page).toHaveURL(STEP(2));

  // The switch is a checkbox: its fields show with it, before the scripts too.
  const name = page.getByRole("textbox", { name: "Nombre de quien lo trae" });
  await expect(name).toBeHidden();
  await page.getByText("Lo trae otra persona").click();
  await expect(name).toBeVisible();

  // A phone with no name: back at its field, the switch still on, nothing saved.
  await page
    .getByRole("textbox", { name: "Su teléfono" })
    .fill(shown(mobile()));
  await next(page);
  await expect(page).toHaveURL(
    /\/app\/recibir\?recepcion=[0-9a-f-]{36}&paso=2&respuesta=[\w-]+$/,
  );
  await expect(name).toHaveAccessibleDescription(
    "Escriba el nombre de quien lo trae: el teléfono va con un nombre.",
  );
  await expect(
    page.getByRole("switch", { name: /^Lo trae otra persona/ }),
  ).toBeChecked();
  expect((await draftOf(car)).step).toBe(1);
  await page
    .getByRole("textbox", { name: "Nombre de quien lo trae" })
    .fill("Beto Ñ Sin");
  await next(page);

  // The shortcuts are off without scripts: the text alone.
  await expect(page).toHaveURL(STEP(3));
  await expect(page.getByRole("button", { name: "Frenos" })).toBeDisabled();
  await page
    .getByRole("textbox", { name: "Lo que dice el cliente" })
    .fill("Ruido atrás.");
  await next(page);
  await expect(page).toHaveURL(STEP(4));
  await page.getByRole("textbox", { name: "Kilometraje" }).fill("48 000");
  await page.getByText("Lleno", { exact: true }).click();
  await next(page);

  // Step 5 without scripts: the vehicle's zones as a list, under the drawing (its own spec: damages.spec.ts).
  await expect(page).toHaveURL(STEP(5));
  await page.getByText("Marcar en una lista", { exact: true }).click();
  await page
    .getByRole("group", { name: "Capó", exact: true })
    .locator("label")
    .filter({ hasText: "Golpe" })
    .click();
  await next(page);
  // Step 6 is required (F2-H3): «No deja nada», a native checkbox.
  await expect(page).toHaveURL(STEP(6));
  await chipOf(page, "No deja nada").click();
  await next(page);
  // Step 7 without scripts: why photos need them, and only «No se pudieron tomar fotos» (F2-I).
  await expect(page).toHaveURL(STEP(7));
  await expect(
    page
      .locator("[data-notice]")
      .filter({ hasText: "Las fotos necesitan JavaScript" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: /^Tomar la foto/ }),
  ).toHaveCount(0);
  await chipOf(page, "No se pudieron tomar fotos").click();
  await page
    .getByRole("textbox", { name: "Por qué no se pudieron tomar" })
    .fill("Sin JavaScript.");
  await next(page);

  // The lower reading, said by the server; discarding needs its confirmation, so the scripts.
  await expect(page).toHaveURL(STEP(8));
  await expect(
    page.getByText("El kilometraje es menor que la última vez"),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Descartar recepción" }),
  ).toHaveCount(0);
  expect(await draftOf(car)).toMatchObject({
    step: 7,
    brought_by_name: "Beto Ñ Sin",
    reported: "Ruido atrás.",
    odometer_km: 48000,
    fuel: 4,
    damages: [{ zone: "hood", kinds: ["dent"] }],
  });

  // Step 8 without scripts: the two ways to accept are the browser's own radios, no date (F2-J3); the chips for the name are off.
  await expect(
    page.getByRole("radio", { name: "El cliente está aquí: acepta ahora" }),
  ).toBeChecked();
  await expect(page.getByLabel("Fecha", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Beto Ñ Sin" })).toBeDisabled();
  const who = page.getByRole("textbox", { name: "Nombre de quien acepta" });
  await who.fill("Beto Ñ Sin");
  // The box left empty: back at its place as sent (docs/forms.md, "Before the scripts"), nothing received.
  await page.getByRole("button", { name: "Recibir" }).click();
  await expect(page).toHaveURL(
    /\/app\/recibir\?recepcion=[0-9a-f-]{36}&paso=8&respuesta=[\w-]+$/,
  );
  const agreed = page.getByRole("checkbox", {
    name: "El cliente revisó y está de acuerdo",
  });
  await expect(agreed).toHaveAccessibleDescription(
    /^Marque que el cliente revisó y está de acuerdo\./,
  );
  await expect(who).toHaveValue("Beto Ñ Sin");
  await expect(agreed).not.toBeChecked();
  await expect(page.getByText(/^No se guardó: corrija lo marcado/)).toHaveCount(
    0,
  );
  expect((await draftOf(car)).step).toBe(7);
  await who.fill("Beto Ñ Sin");
  await page
    .getByText("El cliente revisó y está de acuerdo", { exact: true })
    .click();
  await page.getByRole("button", { name: "Recibir" }).click();
  await expect(page).toHaveURL(RECEIVED);
  await expect(
    page.getByText("Se la informamos después del diagnóstico."),
  ).toBeVisible();
  await expect(
    page.getByText(
      /^Beto Ñ Sin aceptó en el mostrador, con Recepción sin, el /,
    ),
  ).toBeVisible();
  const { rows } = await db.query(
    "SELECT status, accepted_by, promised_at FROM receptions WHERE vehicle_id = $1 ORDER BY created_at DESC LIMIT 1",
    [car],
  );
  expect(rows[0]).toMatchObject({
    status: "received",
    accepted_by: "Beto Ñ Sin",
    promised_at: null,
  });
});

// Step 2 holds three forms (the step, «Cambiar dueño», «Cliente nuevo»): a refusal carried before the scripts reaches only the one that sent it (F2-F4).
test("without scripts, step 2's change of owner: opened, searched, chosen and saved through the page's addresses (F2-F4)", async ({
  page,
}) => {
  const t = await team("dueno-sin");
  const ana = await customer(t, "Ana Ñ Primera");
  await customer(t, "Luis Ñ Segundo");
  const car = await vehicle(t, ana, "BÑT493");
  const draft = await written(
    t,
    "INSERT INTO receptions (shop_id, vehicle_id) VALUES ($1, $2) RETURNING id",
    [t.shopId, car],
  );
  await signIn(page, t.reception.email);
  await page.route(NO_SCRIPTS, (r) => r.abort());
  await page.goto(`/app/recibir?recepcion=${draft}&paso=2`);
  await page.getByRole("link", { name: "El vehículo cambió de dueño" }).click();
  await expect(page).toHaveURL(/&paso=2&cambiar=1$/);
  const owner = page.getByRole("region", { name: "¿De quién es ahora?" });
  const find = owner.getByRole("searchbox", { name: "Buscar al nuevo dueño" });
  await find.fill("luis");
  await find.press("Enter");
  await expect(page).toHaveURL(/&paso=2&cambiar=1&q=luis/);
  await owner.getByRole("link", { name: /Luis Ñ Segundo/ }).click();
  await expect(page).toHaveURL(
    /&paso=2&cambiar=1&dueno=[0-9a-f-]{36}&de=[0-9a-f-]{36}$/,
  );
  await page.getByRole("button", { name: "Cambiar dueño" }).click();
  await expect(page).toHaveURL(
    new RegExp(`recepcion=${draft}&paso=2&aviso=dueno-cambiado$`),
  );
  await expect(page.getByRole("region", { name: "Dueño" })).toContainText(
    "Luis Ñ Segundo",
  );
  expect(
    (
      await db.query(
        "SELECT c.name FROM vehicles v JOIN customers c ON c.id = v.customer_id WHERE v.id = $1",
        [car],
      )
    ).rows,
  ).toEqual([{ name: "Luis Ñ Segundo" }]);
});

test("without scripts, step 2 with its owner erased: the step's refusal is said once", async ({
  page,
}) => {
  const t = await team("borra");
  const ana = await customer(t, "Ana Ñ Borrada");
  const car = await vehicle(t, ana, "BÑT489");
  // Erasing takes the owner's drafts with it: this one starts after, as step 1 still allows.
  await written(
    t,
    "UPDATE customers SET erased_at = now() WHERE id = $1 RETURNING id",
    [ana],
  );
  const draft = await written(
    t,
    "INSERT INTO receptions (shop_id, vehicle_id) VALUES ($1, $2) RETURNING id",
    [t.shopId, car],
  );
  await signIn(page, t.reception.email);
  await page.route(NO_SCRIPTS, (r) => r.abort());
  await page.goto(`/app/recibir?recepcion=${draft}&paso=2`);
  await expect(page.getByText("Su dueño fue borrado")).toBeVisible();
  await page.getByRole("button", { name: "Seguir", exact: true }).click();
  await expect(page).toHaveURL(/&paso=2&respuesta=[\w-]+$/);
  await expect(
    page.getByText(
      "El dueño de este vehículo fue borrado. Cámbielo en este paso antes de seguir.",
    ),
  ).toHaveCount(1);
});

test("a «Seguir» refused for its owner erased: the message goes once the owner is changed, on the same step (DANOS4)", async ({
  page,
}) => {
  const t = await team("cambiado");
  const ana = await customer(t, "Ana Ñ Borrada");
  await customer(t, "Luis Ñ Después");
  const car = await vehicle(t, ana, "BÑT491");
  await written(
    t,
    "UPDATE customers SET erased_at = now() WHERE id = $1 RETURNING id",
    [ana],
  );
  const draft = await written(
    t,
    "INSERT INTO receptions (shop_id, vehicle_id) VALUES ($1, $2) RETURNING id",
    [t.shopId, car],
  );
  await signIn(page, t.reception.email);
  await page.goto(`/app/recibir?recepcion=${draft}&paso=2`);
  await next(page);
  const message = toast(
    page,
    "alert",
    /^El dueño de este vehículo fue borrado/,
  );
  await expect(message).toBeVisible();
  // The search goes in the address, on the same page: still so, still said.
  const owner = page.getByRole("region", { name: "¿De quién es ahora?" });
  await owner
    .getByRole("searchbox", { name: "Buscar al nuevo dueño" })
    .fill("luis");
  await expect(page).toHaveURL(/[?&]q=luis/);
  await expect(message).toBeVisible();
  await owner.getByRole("button", { name: /Luis Ñ Después/ }).click();
  await page.getByRole("button", { name: "Cambiar dueño" }).click();
  await expect(toast(page, "status", "Dueño cambiado.")).toBeVisible();
  await expect(page).toHaveURL(STEP(2));
  await expect(message).toHaveCount(0);
});

test("two saves of one step: the second asks which stays; the owner changed from step 2; a draft discarded", async ({
  browser,
}) => {
  const t = await team("cambia");
  const ana = await customer(t, "Ana Ñ Antes");
  await customer(t, "Luis Ñ Después");
  const car = await vehicle(t, ana, "BÑT488");
  const page = await as(browser, t.reception);
  await page.goto("/app/recibir?placa=BÑT488");
  await page.getByRole("button", { name: "Sí, es este" }).click();
  await expect(page).toHaveURL(STEP(2));
  await next(page);
  await expect(page).toHaveURL(STEP(3));

  // Two tabs on step 3, both typing: the second save meets the first's, and asks, never overwriting it.
  const other = await page.context().newPage();
  await other.goto(page.url());
  const words = (p: Page) =>
    p.getByRole("textbox", { name: "Lo que dice el cliente" });
  await words(other).fill("Segundo.");
  await words(page).fill("Primero.");
  await next(page);
  await expect(page).toHaveURL(STEP(4));
  await next(other);
  const choice = other.getByRole("dialog", {
    name: "Otra pestaña suya guardó este paso mientras usted escribía",
  });
  await expect(choice).toBeVisible();
  expect((await draftOf(car)).reported).toBe("Primero.");
  // «Guardar lo mío»: over the other's, deliberately, and on the same step.
  await choice.getByRole("button", { name: "Guardar lo mío" }).click();
  await expect(toast(other, "status", "Se guardó lo suyo.")).toBeVisible();
  await expect(other).toHaveURL(STEP(3));
  await expect(words(other)).toHaveValue("Segundo.");
  expect((await draftOf(car)).reported).toBe("Segundo.");
  await other.close();

  // The owner changed in step 2 itself (F2-F4): opened, left as it was, opened again, around who brings it, typed and not saved.
  await page.goto(page.url().replace(/paso=4$/, "paso=2"));
  await page.getByText("Lo trae otra persona").click();
  const bringer = page.getByRole("textbox", {
    name: "Nombre de quien lo trae",
  });
  await bringer.fill("Beto Ñ Trae");
  const changed = page.getByRole("link", {
    name: "El vehículo cambió de dueño",
  });
  await changed.click();
  await expect(page).toHaveURL(
    /\/app\/recibir\?recepcion=[0-9a-f-]{36}&paso=2&cambiar=1$/,
  );
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(bringer).toHaveValue("Beto Ñ Trae");
  await expect(page.getByRole("region", { name: "Dueño" })).toContainText(
    "Ana Ñ Antes",
  );
  await page.getByRole("link", { name: "Sigue siendo de Ana" }).click();
  await expect(page).toHaveURL(STEP(2));
  await expect(bringer).toHaveValue("Beto Ñ Trae");
  await changed.click();
  const owner = page.getByRole("region", { name: "¿De quién es ahora?" });
  const find = owner.getByRole("searchbox", { name: "Buscar al nuevo dueño" });
  await find.fill("luis");
  await owner.getByRole("button", { name: /Luis Ñ Después/ }).click();
  await expect(
    owner.getByRole("group", { name: /Luis Ñ Después/ }),
  ).toBeFocused();
  // «Cambiar» goes back to the search; «Cliente nuevo» opens on this page, and its customer is the one chosen.
  await owner.getByRole("button", { name: "Cambiar", exact: true }).click();
  await find.fill("marta");
  await expect(owner.getByRole("status")).toHaveText("Nadie con «marta».");
  await owner.getByRole("button", { name: "Cliente nuevo" }).click();
  await expect(bringer).toBeHidden();
  await page
    .getByRole("textbox", { name: "Nombre completo", exact: true })
    .fill("Marta Ñ Nueva");
  await page
    .getByRole("textbox", { name: "Teléfono", exact: true })
    .fill(shown(mobile()));
  await page.getByRole("button", { name: "Guardar cliente" }).click();
  await expect(
    owner.getByRole("group", { name: /Marta Ñ Nueva/ }),
  ).toBeVisible();
  await expect(page).toHaveURL(
    /&paso=2&cambiar=1&dueno=[0-9a-f-]{36}&de=[0-9a-f-]{36}$/,
  );
  await shots(page, "recibir-cambia-dueno");
  await page.getByRole("button", { name: "Cambiar dueño" }).click();
  await expect(page).toHaveURL(STEP(2));
  await expect(toast(page, "status", "Dueño cambiado.")).toBeVisible();
  await expect(page.getByRole("region", { name: "Dueño" })).toContainText(
    "Marta Ñ Nueva",
  );
  await expect(changed).toBeVisible();
  await expect(bringer).toHaveValue("Beto Ñ Trae");
  await next(page);
  await expect(page).toHaveURL(STEP(3));
  expect((await draftOf(car)).brought_by_name).toBe("Beto Ñ Trae");

  // Discarded from any step, through its confirmation.
  await page.getByRole("button", { name: "Descartar recepción" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("¿Descartar la recepción de BÑT-488?");
  await dialog.getByRole("button", { name: "Descartar" }).click();
  await expect(page).toHaveURL(/\/app\/recibir$/);
  await expect(toast(page, "status", "Recepción descartada.")).toBeVisible();
  await expect(heading(page, "Placa")).toBeVisible();
  expect(await draftOf(car)).toBeUndefined();
  await page.goto("/app");
  await expect(inProgress(page)).toContainText("Ninguna.");
});

test("two saves of step 2: with «Lo trae otra persona» off, the choice shows no one as bringing it (F2-F4)", async ({
  browser,
}) => {
  const t = await team("apaga");
  const ana = await customer(t, "Ana Ñ Apaga");
  const car = await vehicle(t, ana, "BÑT491");
  const draft = await written(
    t,
    "INSERT INTO receptions (shop_id, vehicle_id, brought_by_name) VALUES ($1, $2, 'Carlos Ñ Antes') RETURNING id",
    [t.shopId, car],
  );
  const page = await as(browser, t.reception);
  // This tab hears nothing live: its save itself meets the other's.
  await page.routeWebSocket(/\/realtime\/v1\/websocket/, (ws) =>
    ws.close({ code: 1006 }),
  );
  const other = await page.context().newPage();
  for (const p of [page, other])
    await p.goto(`/app/recibir?recepcion=${draft}&paso=2`);
  const bringer = (p: Page) =>
    p.getByRole("textbox", { name: "Nombre de quien lo trae" });
  // Switched off, its field still holding the saved name: the server keeps no one, and the choice says so.
  await expect(bringer(page)).toHaveValue("Carlos Ñ Antes");
  await page.getByText("Lo trae otra persona").click();
  await expect(bringer(page)).toBeHidden();
  await bringer(other).fill("Lucía Ñ Trae");
  await next(other);
  await expect(other).toHaveURL(STEP(3));
  await next(page);
  const choice = page.getByRole("dialog", {
    name: "Otra pestaña suya guardó este paso mientras usted escribía",
  });
  await expect(choice).toContainText("Lucía Ñ Trae");
  await expect(choice).not.toContainText("Carlos Ñ Antes");
  expect((await draftOf(car)).brought_by_name).toBe("Lucía Ñ Trae");
});

test("without scripts, two saves of one step: the choice comes as a page, «Guardar lo mío» then «Usar lo de …»", async ({
  browser,
}) => {
  const t = await team("choque");
  const ana = await customer(t, "Ana Ñ Choque");
  const car = await vehicle(t, ana, "BÑT489");
  const page = await as(browser, t.reception);
  await page.route(NO_SCRIPTS, (r) => r.abort());
  await page.goto("/app/recibir?placa=BÑT489");
  await page.getByRole("button", { name: "Sí, es este" }).click();
  await expect(page).toHaveURL(STEP(2));
  await next(page);
  await expect(page).toHaveURL(STEP(3));
  const step3 = page.url();
  const words = (p: Page) =>
    p.getByRole("textbox", { name: "Lo que dice el cliente" });
  const first = await as(browser, t.owner);
  const saveAs = async (p: Page, text: string) => {
    await p.goto(step3);
    // Typed once the page runs (its shortcuts come with it): React puts a filled field's saved text back as it takes over.
    await expect(
      p.getByRole("button", { name: "Revisión general" }),
    ).toBeEnabled();
    await words(p).fill(text);
    await next(p);
    await expect(p).toHaveURL(STEP(4));
  };

  // The owner saves step 3 first; this page, read before, saves over nothing: the choice, as a page.
  await saveAs(first, "Primero.");
  await words(page).fill("Segundo.");
  await next(page);
  await expect(page).toHaveURL(/&paso=3&conflicto=1$/);
  await expect(
    heading(page, "Dueña choque guardó este paso antes que usted"),
  ).toBeVisible();
  await expect(page.getByText("Primero.")).toBeVisible();
  await expect(page.getByText("Segundo.")).toBeVisible();
  expect((await draftOf(car)).reported).toBe("Primero.");
  await page.getByRole("button", { name: "Guardar lo mío" }).click();
  await expect(page).toHaveURL(STEP(3));
  await expect(words(page)).toHaveValue("Segundo.");
  expect((await draftOf(car)).reported).toBe("Segundo.");

  // Again, and this time theirs stays: the copy of what was typed goes with the choice.
  await saveAs(first, "Tercero.");
  await words(page).fill("Cuarto.");
  await next(page);
  await expect(page).toHaveURL(/&paso=3&conflicto=1$/);
  await page.getByRole("button", { name: /^Usar lo de / }).click();
  await expect(page).toHaveURL(STEP(3));
  await expect(words(page)).toHaveValue("Tercero.");
  expect((await draftOf(car)).reported).toBe("Tercero.");
  const { rows } = await db.query(
    "SELECT count(*)::int AS n FROM reception_conflicts WHERE shop_id = $1",
    [t.shopId],
  );
  expect(rows[0].n).toBe(0);

  // Another step saved meanwhile is no conflict: this step's own save goes through over it, both kept.
  await first.goto(step3.replace(/paso=3$/, "paso=2"));
  await first.getByText("Lo trae otra persona").click();
  await first
    .getByRole("textbox", { name: "Nombre de quien lo trae" })
    .fill("Pedro Ñ");
  await next(first);
  await expect(first).toHaveURL(STEP(3));
  await words(page).fill("Quinto.");
  await next(page);
  await expect(page).toHaveURL(STEP(4));
  expect(await draftOf(car)).toMatchObject({
    brought_by_name: "Pedro Ñ",
    reported: "Quinto.",
  });
});

test("the browser's back, or «Atrás», shows a step as saved: saving it again is no one else's change", async ({
  browser,
}) => {
  const t = await team("atras");
  const ana = await customer(t, "Ana Ñ Atrás");
  const car = await vehicle(t, ana, "BÑT489");
  const page = await as(browser, t.reception);
  await page.goto("/app/recibir?placa=BÑT489");
  await page.getByRole("button", { name: "Sí, es este" }).click();
  await expect(page).toHaveURL(STEP(2));
  await next(page);
  await expect(page).toHaveURL(STEP(3));
  const words = page.getByRole("textbox", { name: "Lo que dice el cliente" });
  await words.fill("Primero.");
  await next(page);
  await expect(page).toHaveURL(STEP(4));

  await page.goBack();
  await expect(page).toHaveURL(STEP(3));
  await expect(words).toHaveValue("Primero.");
  await words.fill("Segundo.");
  await next(page);
  await expect(page).toHaveURL(STEP(4));
  expect((await draftOf(car)).reported).toBe("Segundo.");

  await page.getByRole("button", { name: "Atrás", exact: true }).click();
  await expect(page).toHaveURL(STEP(3));
  await expect(words).toHaveValue("Segundo.");
  await words.fill("Tercero.");
  await next(page);
  await expect(page).toHaveURL(STEP(4));
  expect((await draftOf(car)).reported).toBe("Tercero.");
});

test("one page, each step its own address: a reload keeps the step, Back walks the steps, and the old addresses lead here (F2-F4)", async ({
  browser,
}) => {
  const t = await team("pasos");
  const ana = await customer(t, "Ana Ñ Pasos");
  const car = await vehicle(t, ana, "BÑT490");
  const page = await as(browser, t.reception);
  await page.goto("/app/recibir?placa=BÑT490");
  await page.getByRole("button", { name: "Sí, es este" }).click();
  const at = async (n: number, title: string) => {
    await expect(page).toHaveURL(STEP(n));
    await expect(heading(page, title)).toBeVisible();
    await expect(page).toHaveTitle(/^Recibir/);
  };
  const name = page.getByRole("textbox", { name: "Nombre de quien lo trae" });
  const words = page.getByRole("textbox", { name: "Lo que dice el cliente" });
  const km = page.getByRole("textbox", { name: "Kilometraje" });

  // Forward, each step reloaded on the way: the same step, as saved.
  await at(2, "Cliente");
  await page.reload();
  await at(2, "Cliente");
  await page.getByText("Lo trae otra persona").click();
  await name.fill("Eva Ñ Trae");
  await next(page);
  await at(3, "Qué reporta el cliente");
  await page.reload();
  await at(3, "Qué reporta el cliente");
  await words.fill("Ruido.");
  await next(page);
  await at(4, "Kilometraje y combustible");
  await page.reload();
  await at(4, "Kilometraje y combustible");
  await km.fill("30 000");
  await page.getByText("¼", { exact: true }).click();
  await next(page);
  await at(5, "Daños visibles");
  await page.reload();
  await at(5, "Daños visibles");
  const none = page.getByRole("checkbox", { name: "Sin daños visibles" });
  await chipOf(page, "Sin daños visibles").click();
  await next(page);
  await at(6, "Pertenencias");
  await page.reload();
  await at(6, "Pertenencias");
  await chipOf(page, "No deja nada").click();
  await next(page);
  await at(7, "Fotos");
  await page.reload();
  await at(7, "Fotos");
  await chipOf(page, "No se pudieron tomar fotos").click();
  const why = page.getByRole("textbox", {
    name: "Por qué no se pudieron tomar",
  });
  await why.fill("Sin luz.");
  await next(page);
  await at(8, "Revisión y aceptación");
  await page.reload();
  await at(8, "Revisión y aceptación");

  // Back, step by step, each as saved; then the search the reception started from.
  await page.goBack();
  await at(7, "Fotos");
  await expect(why).toHaveValue("Sin luz.");
  await page.goBack();
  await at(6, "Pertenencias");
  await page.goBack();
  await at(5, "Daños visibles");
  await expect(none).toBeChecked();
  await page.goBack();
  await at(4, "Kilometraje y combustible");
  await expect(km).toHaveValue("30 000");
  await page.goBack();
  await at(3, "Qué reporta el cliente");
  await expect(words).toHaveValue("Ruido.");
  await page.goBack();
  await at(2, "Cliente");
  await expect(name).toHaveValue("Eva Ñ Trae");
  await page.goBack();
  await expect(page).toHaveURL(/\/app\/recibir\?placa=B%C3%91T490$/);
  await expect(page.getByText("Ya tiene una recepción en curso")).toBeVisible();

  // Step 1 of the draft: the vehicle being received, and on.
  await page.goForward();
  await at(2, "Cliente");
  await page.getByRole("button", { name: "Atrás", exact: true }).click();
  await at(1, "Placa");
  await expect(page.getByText("De Ana Ñ Pasos")).toBeVisible();
  await page.getByRole("link", { name: "Seguir", exact: true }).click();
  await at(2, "Cliente");

  // The addresses before F2-F4, a step not built and none: all on this page.
  const { id } = await draftOf(car);
  await page.goto(`/app/recibir/${id}/reporte`);
  await at(3, "Qué reporta el cliente");
  await page.goto(`/app/recibir/${id}/reporte/conflicto`);
  await at(3, "Qué reporta el cliente");
  await page.goto(`/app/recibir/${id}`);
  await at(8, "Revisión y aceptación");
  await page.goto(`/app/recibir?recepcion=${id}&paso=9`);
  await at(8, "Revisión y aceptación");
  await page.goto(`/app/recibir?recepcion=${id}&paso=resumen`);
  await at(8, "Revisión y aceptación");
  await page.goto("/app/recibir/nuevo/vehiculo?placa=BÑT999");
  await expect(page).toHaveURL(/\/app\/recibir\?placa=B%C3%91T999&agregar=1$/);
  await expect(heading(page, "BÑT-999 es nuevo aquí")).toBeVisible();
});

// A draft past its last step before receiving, as the screens leave it: the customer's step, then each required one (R8, F2-H3).
async function readyToReceive(t: Team, vehicleId: string) {
  const id = await written(
    t,
    "INSERT INTO receptions (shop_id, vehicle_id) VALUES ($1, $2) RETURNING id",
    [t.shopId, vehicleId],
  );
  await written(
    t,
    "UPDATE receptions SET step = 2 WHERE id = $1 RETURNING id",
    [id],
  );
  await written(
    t,
    "UPDATE receptions SET reported = 'Ruido al frenar.', odometer_unreadable = true, fuel = 2, damages = '[]', belongings = '[]', photos_none_reason = 'Sin cámara en esta prueba.', step = 7 WHERE id = $1 RETURNING id",
    [id],
  );
  return id;
}
// The box ticked: what step 8 needs at the counter.
async function agreed(page: Page) {
  await page
    .getByText("El cliente revisó y está de acuerdo", { exact: true })
    .click();
}

test("«Recibir», a step or a discard on a reception someone else received meanwhile: the reception's page says it, until it is closed or the page is left", async ({
  browser,
}) => {
  const t = await team("tarde");
  const ana = await customer(t, "Ana Ñ Tarde");
  const said = (page: Page) =>
    toast(page, "alert", /^Otra persona ya recibió este vehículo/);
  const page = await as(browser, t.reception);
  // This tab hears nothing live: its own «Recibir» meets the other's.
  await withoutLive(page);
  const late = async (
    plate: string,
    step: number,
    words: string,
    press: () => Promise<void>,
  ) => {
    const id = await readyToReceive(t, await vehicle(t, ana, plate));
    await page.goto(`/app/recibir?recepcion=${id}&paso=${step}`);
    if (step === 8) await agreed(page);
    await receiveAsOwner(db, "id = $1", [id]);
    await press();
    await expect(page).toHaveURL(new RegExp(`/app/recepciones/${id}$`));
    await expect(
      page.getByRole("heading", { level: 1, name: /^Recepción R-/ }),
    ).toBeVisible();
    await expect(said(page)).toContainText(words);
    // Said once: nothing else beside it.
    await expect(page.locator("[data-toaster] [data-variant]")).toHaveCount(1);
  };
  const button = (name: string | RegExp) => page.getByRole("button", { name });
  const receive = () => button("Recibir").click();
  const unsaved = "Lo que usted escribió no se guardó.";
  await late("BÑT581", 8, unsaved, receive);
  // Longer than what closes by itself.
  await page.waitForTimeout(6_000);
  await expect(said(page)).toBeVisible();
  await said(page).getByRole("button", { name: "Cerrar aviso" }).click();
  await expect(said(page)).toHaveCount(0);

  // A step sent again with nothing typed in it, and a discard.
  await late("BÑT583", 3, unsaved, () => button(/^Seguir/).click());
  await late("BÑT584", 3, "ya no se puede descartar.", async () => {
    await button("Descartar recepción").click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Descartar" })
      .click();
  });

  await late("BÑT582", 8, unsaved, receive);
  await page.getByRole("link", { name: "Ana Ñ Tarde" }).click();
  await expect(page).toHaveURL(/\/app\/clientes\/[0-9a-f-]{36}$/);
  await expect(said(page)).toHaveCount(0);
});

test("that refusal, closed, never comes back with Back: the draft's step leads to the reception, which says only that it was received", async ({
  browser,
}) => {
  const t = await team("tardeatras");
  const ana = await customer(t, "Ana Ñ Atrás");
  const id = await readyToReceive(t, await vehicle(t, ana, "BÑT585"));
  const page = await as(browser, t.reception);
  await withoutLive(page);
  await page.goto(`/app/recibir?recepcion=${id}&paso=7`);
  await page.getByRole("button", { name: /^Seguir/ }).click();
  await agreed(page);
  await receiveAsOwner(db, "id = $1", [id]);
  await page.getByRole("button", { name: "Recibir" }).click();
  const refused = toast(
    page,
    "alert",
    /^Otra persona ya recibió este vehículo/,
  );
  await expect(refused).toBeVisible();
  await refused.getByRole("button", { name: "Cerrar aviso" }).click();
  await expect(refused).toHaveCount(0);

  await page.goBack();
  await expect(
    toast(page, "status", "Esa recepción ya se recibió: así quedó."),
  ).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/app/recepciones/${id}$`));
  await expect(refused).toHaveCount(0);
});

test("the received reception: its page for every member, the histories' lines that lead there, and its old draft address (F2-H)", async ({
  browser,
}) => {
  const t = await team("recibida");
  const ana = await customer(t, "Ana Ñ Recibida");
  const car = await vehicle(t, ana, "BÑT577");
  const id = await readyToReceive(t, car);
  const owner = await as(browser, t.owner);
  await owner.goto(`/app/recibir?recepcion=${id}&paso=8`);
  await agreed(owner);
  await owner.getByRole("button", { name: "Recibir" }).click();
  await expect(owner).toHaveURL(RECEIVED);
  const title = owner.getByRole("heading", { level: 1 });
  await expect(title).toHaveText(/^Recepción R-\d{4}$/);
  const number = (await title.textContent())!.replace("Recepción ", "");

  // The vehicle's and the customer's histories: a line each, its number a link to the page.
  await owner.getByRole("link", { name: /BÑT-577/ }).click();
  await expect(owner).toHaveURL(/\/app\/vehiculos\/[0-9a-f-]{36}$/);
  const history = owner.getByRole("region", { name: "Historial" });
  await expect(history).toContainText(
    `Dueña recibida lo recibió: recepción ${number}.`,
  );
  await history.getByRole("link", { name: number }).click();
  await expect(owner).toHaveURL(RECEIVED);
  await owner.getByRole("link", { name: "Ana Ñ Recibida" }).click();
  await expect(owner).toHaveURL(/\/app\/clientes\/[0-9a-f-]{36}$/);
  await expect(owner.getByRole("region", { name: "Historial" })).toContainText(
    `Dueña recibida recibió el vehículo BÑT-577: recepción ${number}.`,
  );

  // Its draft's address, left open on another phone, leads to it; the scripts take the answer's code out of the address (Flash).
  const reception = await as(browser, t.reception);
  await reception.goto(`/app/recibir?recepcion=${id}&paso=8`);
  await expect(reception).toHaveURL(new RegExp(`/app/recepciones/${id}$`));
  await expect(
    toast(
      reception,
      "status",
      "Esa recepción ya se recibió: así quedó.",
      "info",
    ),
  ).toBeVisible();
  await expect(
    reception.getByRole("heading", { level: 1, name: `Recepción ${number}` }),
  ).toBeVisible();

  // A mechanic reads it too (R12); its contacts are not theirs (live.spec.ts).
  const mechanic = await as(browser, t.mechanic);
  await mechanic.goto(`/app/recepciones/${id}`);
  await expect(
    mechanic.getByRole("heading", { level: 1, name: `Recepción ${number}` }),
  ).toBeVisible();
  await expect(
    mechanic.getByRole("link", { name: "Ana Ñ Recibida" }),
  ).toBeVisible();

  // Another shop's owner finds nothing there.
  const stranger = await team("recibida-otro");
  const theirs = await as(browser, stranger.owner);
  await theirs.goto(`/app/recepciones/${id}`);
  await expect(theirs.getByText("No encontramos esa página")).toBeVisible();
  await expect(theirs.getByText("Ana Ñ Recibida")).toHaveCount(0);
});

test("step 8 and the estimated date by keyboard on a computer: the arrows choose how the customer accepts, Space ticks the box, Enter receives; the calendar and the clock by their keys (F2-H2, F2-J3)", async ({
  browser,
}) => {
  const t = await team("teclado8");
  const car = await vehicle(t, await customer(t, "Ana Ñ Teclado"), "BÑT578");
  const id = await readyToReceive(t, car);
  const page = await as(browser, t.reception);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/app/recibir?recepcion=${id}&paso=8`);
  const here = page.getByRole("radio", {
    name: "El cliente está aquí: acepta ahora",
  });
  const away = page.getByRole("radio", {
    name: "El cliente no está: aceptará por enlace",
  });
  const agreed = page.getByRole("checkbox", {
    name: "El cliente revisó y está de acuerdo",
  });
  const name = page.getByRole("textbox", { name: "Nombre de quien acepta" });
  await expect(here).toBeChecked();
  // «Aceptará por enlace»: the box and the name go, and what happens next is said.
  await here.focus();
  await page.keyboard.press("ArrowDown");
  await expect(away).toBeChecked();
  await expect(agreed).toBeHidden();
  await expect(name).toBeHidden();
  await expect(
    page.getByText(/^Al tocar «Recibir», la recepción queda/),
  ).toBeVisible();
  await page.keyboard.press("ArrowUp");
  await expect(here).toBeChecked();
  // The customer's notice comes before the box that says they agree (F2-K).
  await page.keyboard.press("Tab");
  await expect(
    page.getByRole("link", { name: /^Ver el aviso de privacidad/ }),
  ).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(agreed).toBeFocused();
  await page.keyboard.press("Space");
  await expect(agreed).toBeChecked();
  await page.keyboard.press("Tab");
  await expect(name).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(RECEIVED);
  expect(
    (await db.query("SELECT status FROM receptions WHERE id = $1", [id]))
      .rows[0].status,
  ).toBe("received");

  // «Poner fecha estimada»: the calendar and the clock by their keys (F2-H2).
  await page.getByRole("link", { name: "Poner fecha estimada" }).click();
  await expect(page).toHaveURL(new RegExp(`/app/recepciones/${id}/fecha$`));
  const date = dateField(page);
  await expect(date).toHaveAttribute("type", "text");
  await date.focus();
  await page.keyboard.press("Alt+ArrowDown");
  const calendar = page.getByRole("dialog", { name: "Elegir la fecha" });
  await expect(calendar.getByRole("button", { name: /, hoy$/ })).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await expect(date).toHaveValue(dayShown(crDayIn(1)));
  // Picked, the focus moves on to the time: the clock opens on its first hour.
  await expect(timeField(page)).toBeFocused();
  await page.keyboard.press("Alt+ArrowDown");
  const clock = page.getByRole("dialog", { name: "Elegir la hora" });
  const hour = (n: string) =>
    clock
      .getByRole("group", { name: "Hora", exact: true })
      .getByRole("button", { name: n, exact: true });
  await expect(hour("1")).toBeFocused();
  for (let i = 0; i < 3; i++) await page.keyboard.press("ArrowRight");
  await expect(hour("4")).toBeFocused();
  await page.keyboard.press("Enter");
  // The minutes keep 00; a. m. or p. m. next.
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await expect(timeField(page)).toHaveValue("4:00 p. m.");
  await page.keyboard.press("Tab");
  await expect(clock.getByRole("button", { name: "Listo" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(clock).toBeHidden();
  await page.getByRole("button", { name: "Guardar fecha estimada" }).focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(RECEIVED);
  await expect(toast(page, "status", "Fecha estimada guardada.")).toBeVisible();
  await expect(
    page.getByText("Mañana, 4:00 p. m.", { exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("region", { name: "Historial" })).toContainText(
    "Fecha estimada: mañana, 4:00 p. m.",
  );
  await expect(
    page.getByRole("link", { name: "Cambiar fecha estimada" }),
  ).toBeVisible();
});
