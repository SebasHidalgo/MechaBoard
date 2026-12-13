import { randomInt } from "node:crypto";
import type { Browser, Page } from "@playwright/test";
import pg from "pg";
import { createAccount, named, signIn } from "../support/auth";
import { shots } from "../support/shots";
import { shopWithOwner } from "../support/shops";
import { expect, test } from "../support/test";
import { toast } from "../support/toasts";

// Receiving a vehicle (F2-F; docs/f2.md, R8): the plate first, steps 1 to 4 saved on the server, each role, isolation, no scripts.
const NO_SCRIPTS = "**/_next/static/chunks/**/*.js";
const db = new pg.Pool({ connectionString: process.env.DIRECT_URL });
test.afterAll(() => db.end());

const mobile = () => `8${String(randomInt(1_000_000, 9_999_999))}`;
const shown = (d: string) => `${d.slice(0, 4)}-${d.slice(4)}`;
const STEP = (slug: string) =>
  new RegExp(`/app/recibir/([0-9a-f-]{36})/${slug}(\\?aviso=[\\w-]+)?$`);
const SUMMARY = /\/app\/recibir\/([0-9a-f-]{36})$/;

type Person = { email: string; id: string };
async function person(tag: string, name: string): Promise<Person> {
  const email = `rec-${tag}+${Date.now()}${randomInt(1000)}@mechaboard.test`;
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
  } finally {
    client.release();
  }
}
const customer = (t: Team, name: string, phone = mobile()) =>
  written(
    t,
    `INSERT INTO customers (shop_id, kind, name, phone, has_whatsapp)
     VALUES ($1, 'person', $2, $3, true) RETURNING id`,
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
// A visit before, received as F2-H will: its report and its reading.
async function visited(t: Team, vehicleId: string) {
  const id = await written(
    t,
    `INSERT INTO receptions (shop_id, vehicle_id, reported, odometer_km, fuel)
     VALUES ($1, $2, 'Cambio de aceite.', 52000, 2) RETURNING id`,
    [t.shopId, vehicleId],
  );
  await db.query(
    "UPDATE receptions SET status = 'received' WHERE id = $1 RETURNING id",
    [id],
  );
}
const draftOf = (vehicleId: string) =>
  db
    .query(
      `SELECT id, step, brought_by_name, brought_by_phone, reported, odometer_km, fuel, customer_id
       FROM receptions WHERE vehicle_id = $1 AND status = 'draft'`,
      [vehicleId],
    )
    .then((r) => r.rows[0]);

async function as(browser: Browser, who: Person) {
  const page = await (
    await browser.newContext({ viewport: { width: 390, height: 844 } })
  ).newPage();
  await signIn(page, who.email);
  return page;
}

const search = (page: Page) =>
  page.getByRole("searchbox", { name: "Placa", exact: true });
const heading = (page: Page, name: string | RegExp) =>
  page.getByRole("heading", { level: 1, name });
const next = (page: Page) =>
  page.getByRole("button", { name: "Seguir", exact: true }).click();
const inProgress = (page: Page) =>
  page.getByRole("region", { name: "En curso" });

test("a known plate, from the search to the draft's summary, on a phone", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const t = await team("conocida");
  const marta = await customer(t, "Marta Ñ Conocida");
  const car = await vehicle(t, marta, "BÑT482");
  await visited(t, car);
  await signIn(page, t.reception.email);
  await page.getByRole("link", { name: "Recibir" }).first().click();
  await expect(heading(page, "Recibir un vehículo")).toBeVisible();
  await expect(inProgress(page)).toContainText("Ninguna.");

  // Typed as it comes: lower case, a space for the hyphen.
  await search(page).fill("bñt 482");
  const match = page.getByRole("region", { name: "¿Es este?" });
  await expect(match).toContainText("Marta Ñ Conocida");
  await expect(match).toContainText("52 000 km");
  await shots(page, "recibir-encontrado");
  await page.getByRole("button", { name: "Sí, es este" }).click();

  // Step 2: the owner, and who brings it.
  await expect(page).toHaveURL(STEP("cliente"));
  await expect(heading(page, "Cliente")).toBeVisible();
  await expect(page.getByText("Paso 2 de 4")).toBeVisible();
  await expect(page.getByRole("region", { name: "Dueño" })).toContainText(
    "Marta Ñ Conocida",
  );
  await page.getByText("Lo trae otra persona").click();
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
  await expect(page).toHaveURL(STEP("reporte"));
  await expect(heading(page, "Qué reporta el cliente")).toBeVisible();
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

  // Step 4: a reading under the last one warns, and lets it through.
  await expect(page).toHaveURL(STEP("kilometraje"));
  await expect(page.getByText(/^Última vez: 52 000 km/)).toBeVisible();
  const km = page.getByRole("textbox", { name: "Kilometraje" });
  await km.pressSequentially("48000");
  await expect(km).toHaveValue("48 000");
  await expect(
    page.getByRole("status").filter({ hasText: "Es menos que la última vez" }),
  ).toContainText("Es menos que la última vez (52 000 km).");
  await page.getByText("½", { exact: true }).click();
  await expect(page.getByRole("radio", { name: "Medio" })).toBeChecked();
  await shots(page, "recibir-kilometraje");
  await next(page);

  await expect(page).toHaveURL(SUMMARY);
  await expect(heading(page, "Lo anotado")).toBeVisible();
  await expect(page.getByText(/^BÑT-482, .*Queda en «En curso»/)).toBeVisible();
  await expect(
    page.getByText("El kilometraje es menor que la última vez"),
  ).toBeVisible();
  for (const text of [
    "Marta Ñ Conocida · Lo trae Beto Ñ Trae",
    "Frenos. Chilla al frenar.",
    "48 000 km · Combustible: ½",
  ])
    await expect(
      page.getByRole("definition").filter({ hasText: text }),
    ).toHaveCount(1);
  await shots(page, "recibir-resumen");
  expect(await draftOf(car)).toMatchObject({
    step: 4,
    customer_id: marta,
    brought_by_name: "Beto Ñ Trae",
    brought_by_phone: `+506${beto}`,
    reported: "Frenos. Chilla al frenar.",
    odometer_km: 48000,
    fuel: 2,
  });

  // It waits in «En curso».
  await page.getByRole("link", { name: "Listo" }).click();
  await expect(page).toHaveURL(/\/app\/recibir$/);
  await expect(inProgress(page)).toContainText("BÑT-482");
  await expect(inProgress(page)).toContainText("Lista para revisar");
  await shots(page, "recibir-en-curso");
});

test("an unknown plate: «Dueño» in the vehicle's form; «Cliente nuevo» in place, cancelled, then saved, and nothing typed is lost", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const t = await team("nueva");
  await signIn(page, t.reception.email);
  await page.goto("/app/recibir");
  await search(page).fill("cl 248133");
  const fresh = page.getByRole("region", { name: "CL-248133 es nuevo aquí" });
  await expect(fresh).toBeVisible();
  await shots(page, "recibir-nueva");
  await fresh.getByRole("link", { name: "Agregar vehículo" }).click();

  // The vehicle: the plate waits for its type (F2-F3), the types its class suggests first (F2-F, point 6).
  await expect(page).toHaveURL(
    /\/app\/recibir\/nuevo\/vehiculo\?placa=CL248133$/,
  );
  await expect(heading(page, "Nuevo vehículo: CL-248133")).toBeVisible();
  const plate = page.getByRole("textbox", { name: "Placa", exact: true });
  await expect(plate).toBeDisabled();
  await expect(plate).toHaveValue("");
  const kind = page
    .getByRole("combobox", { name: "Tipo de vehículo" })
    .and(page.locator(":not(select)"));
  await kind.click();
  const list = page.getByRole("listbox", { name: "Tipo de vehículo" });
  const suggested = list.getByRole("group", { name: "Según la placa" });
  await expect(suggested.getByRole("option")).toHaveText([
    "Pickup",
    /^Panel o furgoneta/,
    /^Camión liviano/,
  ]);
  await suggested.getByRole("option", { name: "Pickup" }).click();
  // A pickup has two classes; the search's CL names one, so the plate shows in it.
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
  await expect(page).toHaveURL(STEP("cliente"));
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

// Reception's new vehicle for a searched plate, straight to its form.
const unknown = (page: Page, searched: string) =>
  page.goto(
    `/app/recibir/nuevo/vehiculo?${new URLSearchParams({ placa: searched })}`,
  );
const plateField = (page: Page) =>
  page.getByRole("textbox", { name: "Placa", exact: true });
const plateClass = (page: Page, name: string) =>
  page
    .getByRole("group", { name: "Clase de placa" })
    .getByRole("radio", { name, exact: true });
const pickClass = (page: Page, name: string) =>
  page
    .getByRole("group", { name: "Clase de placa" })
    .getByText(name, { exact: true })
    .click();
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
const waitsFor = async (page: Page, what: "el tipo" | "la clase") => {
  await expect(plateField(page)).toBeDisabled();
  await expect(plateField(page)).toHaveValue("");
  await expect(plateField(page)).toHaveAttribute(
    "placeholder",
    `Primero elija ${what}`,
  );
};
const misfit = (prefix: string) =>
  `Después de «${prefix}-» van solo números. Si la placa es de otra clase, elija «Otra placa».`;

test("an unknown plate waits for its type and class: the prefix added once, the rest as searched, through a reload and «Cliente nuevo»", async ({
  page,
}) => {
  test.setTimeout(240_000);
  const t = await team("espera");
  await signIn(page, t.reception.email);
  const plate = plateField(page);

  // MOT: the search had it already, so it is not doubled; kept through a reload, before the type and after it.
  await page.goto("/app/recibir");
  await search(page).fill("mot123456");
  await page
    .getByRole("region", { name: /es nuevo aquí$/ })
    .getByRole("link", { name: "Agregar vehículo" })
    .click();
  await expect(page).toHaveURL(/\?placa=MOT123456$/);
  await waitsFor(page, "el tipo");
  await page.reload();
  await waitsFor(page, "el tipo");
  await pickType(page, /^Motocicleta/);
  await expect(plateClass(page, "Motocicleta")).toBeChecked();
  await expect(plate).toBeEnabled();
  await expect(plate).toHaveValue("MOT-123456");
  await page.waitForTimeout(400);
  await page.reload();
  await expect(plate).toHaveValue("MOT-123456");
  await expect(plateClass(page, "Motocicleta")).toBeChecked();

  // A plate MOT does not fit: MOT before it, and the field says so; another type changes only the prefix, and one that fits keeps it.
  await unknown(page, "ABC123");
  await waitsFor(page, "el tipo");
  await pickType(page, /^Motocicleta/);
  await expect(plate).toHaveValue("MOT-ABC123");
  await expect(plate).toHaveAttribute("aria-invalid", "true");
  await expect(plate).toHaveAccessibleDescription(misfit("MOT"));
  await pickType(page, /^Pickup/);
  await waitsFor(page, "la clase");
  await pickClass(page, "Particular");
  await expect(plate).toHaveValue("ABC-123");
  await expect(plate).not.toHaveAttribute("aria-invalid", "true");
  await pickType(page, /^Panel o furgoneta/);
  await expect(plateClass(page, "Particular")).toBeChecked();
  await expect(plate).toHaveValue("ABC-123");
  await pickClass(page, "Otra placa");
  await expect(plate).toHaveValue("ABC-123");
  await pickClass(page, "Carga liviana");
  await expect(plate).toHaveValue("CL-ABC123");
  await expect(plate).toHaveAccessibleDescription(misfit("CL"));

  // A bus waits for its class too: SJB before the digits searched, never instead of them.
  await unknown(page, "4821");
  await pickType(page, /^Buseta/);
  await waitsFor(page, "la clase");
  await pickClass(page, "SJB");
  await expect(plate).toHaveValue("SJB-4821");
  await pickClass(page, "HB");
  await expect(plate).toHaveValue("HB-4821");
  await pickClass(page, "Particular");
  await expect(plate).toHaveValue("4821");

  // CL, Particular and «Otra placa»: each with the plate as searched.
  await unknown(page, "248135");
  await pickType(page, /^Camión liviano/);
  await expect(plateClass(page, "Carga liviana")).toBeChecked();
  await expect(plate).toHaveValue("CL-248135");
  await unknown(page, "BÑR482");
  await pickType(page, /^Automóvil/);
  await expect(plateClass(page, "Particular")).toBeChecked();
  await expect(plate).toHaveValue("BÑR-482");
  await unknown(page, "TSJ1234");
  await pickType(page, /^Cuadraciclo/);
  await expect(plate).toHaveValue("TSJ-1234");
  await expect(page.locator("#plate-class")).toHaveText("Clase: Taxi");

  // «Cliente nuevo» and back, cancelled and then saved: the search still waits for its type.
  await unknown(page, "SJB5678");
  await waitsFor(page, "el tipo");
  const owner = page.getByRole("region", { name: "Dueño" });
  await owner
    .getByRole("searchbox", { name: "Buscar al dueño" })
    .fill("Marta Ñ Espera");
  await owner.getByRole("button", { name: "Cliente nuevo" }).click();
  await page.getByRole("button", { name: "Cancelar" }).click();
  await waitsFor(page, "el tipo");
  await owner.getByRole("button", { name: "Cliente nuevo" }).click();
  await page
    .getByRole("textbox", { name: "Teléfono", exact: true })
    .fill(shown(mobile()));
  await page.getByRole("button", { name: "Guardar cliente" }).click();
  await expect(toast(page, "status", "Cliente agregado.")).toBeVisible();
  await expect(page).toHaveURL(/[?&]cliente=[0-9a-f-]{36}/);
  await waitsFor(page, "el tipo");
  await pickType(page, /^Autobús/);
  await expect(plateClass(page, "SJB, San José")).toBeChecked();
  await expect(plate).toHaveValue("SJB-5678");
  await page.getByRole("button", { name: "Guardar y seguir" }).click();
  await expect(page).toHaveURL(STEP("cliente"));
  const { rows } = await db.query(
    "SELECT plate, type FROM vehicles WHERE shop_id = $1",
    [t.shopId],
  );
  expect(rows).toEqual([{ plate: "SJB5678", type: "bus" }]);
});

test("«Usar ese cliente» in place, for one deleted meanwhile: the new customer's form stays as typed, and says why", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const t = await team("usado");
  const phone = mobile();
  const olga = await customer(t, "Olga Ñ Repetida", phone);
  await signIn(page, t.reception.email);
  await page.goto("/app/recibir/nuevo/vehiculo?placa=BÑT321");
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
  // Another person deletes her meanwhile: this page cannot know until it asks.
  await db.query("DELETE FROM customers WHERE id = $1", [olga]);
  await use.click();
  await expect(
    toast(page, "alert", "Ese cliente ya no está en el taller.", "warning"),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Cliente nuevo" }),
  ).toBeVisible();
  await expect(name).toHaveValue("Olga Ñ Otra");
});

test("an unknown plate's owner among many: the list scrolls in its place, «Cliente nuevo» stays below it; chosen, changed and chosen again", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const t = await team("muchos");
  for (let i = 1; i <= 25; i++)
    await customer(t, `Mora Ñ ${String(i).padStart(2, "0")}`);
  await signIn(page, t.reception.email);
  await page.goto("/app/recibir/nuevo/vehiculo?placa=BTR482");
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
    const top = window.scrollY;
    el.scrollTo(0, el.scrollHeight);
    const last = el.querySelector("li:last-child")!.getBoundingClientRect();
    return {
      rows: el.clientHeight / row,
      scrolls: el.scrollHeight > el.clientHeight,
      bottom: el.getBoundingClientRect().bottom,
      lastShown: last.bottom <= el.getBoundingClientRect().bottom + 1,
      moved: window.scrollY !== top,
    };
  });
  expect(box.scrolls).toBe(true);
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
  await expect(page).toHaveURL(STEP("cliente"));
  await expect(page.getByRole("region", { name: "Dueño" })).toContainText(
    "Mora Ñ 12",
  );
});

test("without scripts: an unknown plate's owner, refused when missing, then searched, added and chosen through the page's own addresses", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const t = await team("sin-placa");
  await signIn(page, t.reception.email);
  await page.route(NO_SCRIPTS, (r) => r.abort());
  await page.goto("/app/recibir");
  await search(page).fill("cl 248134");
  await page.getByRole("button", { name: "Buscar" }).click();
  await page.getByRole("link", { name: "Agregar vehículo" }).click();
  await expect(page).toHaveURL(
    /\/app\/recibir\/nuevo\/vehiculo\?placa=CL248134$/,
  );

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
    /\/app\/recibir\/nuevo\/vehiculo\?placa=CL248134&cliente=[0-9a-f-]{36}&aviso=cliente-agregado$/,
  );
  await expect(owner.getByRole("group", { name: /Rosa Ñ Sin/ })).toBeVisible();
  await page.getByLabel("Tipo de vehículo").selectOption("pickup");
  await page.getByRole("button", { name: "Guardar y seguir" }).click();
  await expect(page).toHaveURL(STEP("cliente"));
  await expect(page.getByRole("region", { name: "Dueño" })).toContainText(
    "Rosa Ñ Sin",
  );
});

test("a draft resumes after the page is closed, on another phone and by another person", async ({
  browser,
}) => {
  test.setTimeout(180_000);
  const t = await team("sigue");
  const luis = await customer(t, "Luis Ñ Vuelve");
  const car = await vehicle(t, luis, "BÑT483");
  const first = await as(browser, t.reception);
  await first.goto("/app/recibir?placa=BÑT-483");
  await first.getByRole("button", { name: "Sí, es este" }).click();
  await expect(first).toHaveURL(STEP("cliente"));
  await first.getByText("Lo trae otra persona").click();
  await first
    .getByRole("textbox", { name: "Nombre de quien lo trae" })
    .fill("Ana Ñ Trae");
  await next(first);
  await expect(first).toHaveURL(STEP("reporte"));
  await first.context().close();

  // The same person on another phone: «En curso» opens where it stopped.
  const again = await as(browser, t.reception);
  await again.goto("/app/recibir");
  const row = inProgress(again).getByRole("link", { name: /BÑT-483/ });
  await expect(row).toContainText("Sigue en: Qué reporta el cliente");
  await row.click();
  await expect(again).toHaveURL(STEP("reporte"));
  await again.getByRole("link", { name: "Atrás" }).click();
  await expect(again).toHaveURL(STEP("cliente"));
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
  await expect(owner).toHaveURL(STEP("reporte"));
  expect((await draftOf(car)).step).toBe(2);
});

test("a mechanic does not receive: no section, and a reception's address says so", async ({
  browser,
}) => {
  test.setTimeout(120_000);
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
    `/app/recibir/${draft}/cliente`,
    `/app/recibir/${draft}`,
    "/app/recibir/nuevo/vehiculo?placa=BÑT999",
  ]) {
    await page.goto(path);
    await expect(
      page.getByText("Recibir es para Dueño, Administración y Recepción"),
    ).toBeVisible();
    await expect(page.getByText("Ana Ñ Rol")).toHaveCount(0);
  }
  await shots(page, "recibir-mecanico");
});

test("another shop's drafts and vehicles are out of reach, even sent by hand", async ({
  browser,
}) => {
  test.setTimeout(150_000);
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
  await page.goto(`/app/recibir/${draft}/reporte`);
  await expect(page).toHaveURL(/\/app\/recibir(\?aviso=recepcion-no-esta)?$/);
  await expect(
    toast(
      page,
      "alert",
      "Esa recepción ya no está: la descartaron, o pasó 7 días sin cambios.",
    ),
  ).toBeVisible();
  await expect(inProgress(page)).toContainText("Ninguna.");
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

test("without scripts: the search, each step, a refusal at its field and the summary's warning", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const t = await team("sin");
  const marta = await customer(t, "Marta Ñ Sin Guion");
  const car = await vehicle(t, marta, "BÑT487");
  await visited(t, car);
  await signIn(page, t.reception.email);
  await page.route(NO_SCRIPTS, (r) => r.abort());

  await page.goto("/app/recibir");
  await search(page).fill("bñt 487");
  await page.getByRole("button", { name: "Buscar" }).click();
  await expect(page).toHaveURL(/\/app\/recibir\?placa=/);
  await page.getByRole("button", { name: "Sí, es este" }).click();
  await expect(page).toHaveURL(STEP("cliente"));

  // A phone with no name: back at its field, nothing saved.
  await page.getByText("Lo trae otra persona").click();
  await page
    .getByRole("textbox", { name: "Su teléfono" })
    .fill(shown(mobile()));
  await next(page);
  await expect(page).toHaveURL(
    /\/app\/recibir\/[0-9a-f-]{36}\/cliente\?respuesta=[\w-]+$/,
  );
  await expect(
    page.getByRole("textbox", { name: "Nombre de quien lo trae" }),
  ).toHaveAccessibleDescription(
    "Escriba el nombre de quien lo trae: el teléfono va con un nombre.",
  );
  expect((await draftOf(car)).step).toBe(1);
  await page
    .getByRole("textbox", { name: "Nombre de quien lo trae" })
    .fill("Beto Ñ Sin");
  await next(page);

  // No shortcuts without scripts: the text alone.
  await expect(page).toHaveURL(STEP("reporte"));
  await expect(page.getByRole("button", { name: "Frenos" })).toHaveCount(0);
  await page
    .getByRole("textbox", { name: "Lo que dice el cliente" })
    .fill("Ruido atrás.");
  await next(page);
  await expect(page).toHaveURL(STEP("kilometraje"));
  await page.getByRole("textbox", { name: "Kilometraje" }).fill("48 000");
  await page.getByText("Lleno", { exact: true }).click();
  await next(page);

  // The lower reading, said by the server; discarding needs its confirmation, so the scripts.
  await expect(page).toHaveURL(SUMMARY);
  await expect(
    page.getByText("El kilometraje es menor que la última vez"),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Descartar recepción" }),
  ).toHaveCount(0);
  expect(await draftOf(car)).toMatchObject({
    step: 4,
    brought_by_name: "Beto Ñ Sin",
    reported: "Ruido atrás.",
    odometer_km: 48000,
    fuel: 4,
  });
});

test("two saves of one step: the second asks which stays; the owner changed from step 2; a draft discarded", async ({
  browser,
}) => {
  test.setTimeout(180_000);
  const t = await team("cambia");
  const ana = await customer(t, "Ana Ñ Antes");
  await customer(t, "Luis Ñ Después");
  const car = await vehicle(t, ana, "BÑT488");
  const page = await as(browser, t.reception);
  await page.goto("/app/recibir?placa=BÑT488");
  await page.getByRole("button", { name: "Sí, es este" }).click();
  await expect(page).toHaveURL(STEP("cliente"));
  await next(page);
  await expect(page).toHaveURL(STEP("reporte"));

  // Two tabs on step 3, both typing: the second save meets the first's, and asks, never overwriting it.
  const other = await page.context().newPage();
  await other.goto(page.url());
  const words = (p: Page) =>
    p.getByRole("textbox", { name: "Lo que dice el cliente" });
  await words(other).fill("Segundo.");
  await words(page).fill("Primero.");
  await next(page);
  await expect(page).toHaveURL(STEP("kilometraje"));
  await next(other);
  const choice = other.getByRole("dialog", {
    name: "Otra pestaña suya guardó este paso mientras usted escribía",
  });
  await expect(choice).toBeVisible();
  expect((await draftOf(car)).reported).toBe("Primero.");
  // «Guardar lo mío»: over the other's, deliberately, and on the same step.
  await choice.getByRole("button", { name: "Guardar lo mío" }).click();
  await expect(toast(other, "status", "Se guardó lo suyo.")).toBeVisible();
  await expect(other).toHaveURL(STEP("reporte"));
  await expect(words(other)).toHaveValue("Segundo.");
  expect((await draftOf(car)).reported).toBe("Segundo.");
  await other.close();

  // «Cambiar dueño» from step 2, and back to it.
  await page.goto(page.url().replace(/kilometraje$/, "cliente"));
  await page.getByRole("link", { name: "Cambiar dueño" }).click();
  await expect(page).toHaveURL(
    /\/app\/vehiculos\/[0-9a-f-]{36}\/dueno\?volver=/,
  );
  const owner = page.getByRole("region", { name: "Dueño" });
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
  await expect(page).toHaveURL(/\/dueno\?volver=[^&]+&dueno=[0-9a-f-]{36}$/);
  await page.getByRole("button", { name: "Cambiar dueño" }).click();
  await expect(page).toHaveURL(STEP("cliente"));
  await expect(toast(page, "status", "Dueño cambiado.")).toBeVisible();
  await expect(page.getByRole("region", { name: "Dueño" })).toContainText(
    "Marta Ñ Nueva",
  );

  // Discarded from any step, through its confirmation.
  await page.getByRole("button", { name: "Descartar recepción" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("¿Descartar la recepción de BÑT-488?");
  await dialog.getByRole("button", { name: "Descartar" }).click();
  await expect(page).toHaveURL(/\/app\/recibir$/);
  await expect(toast(page, "status", "Recepción descartada.")).toBeVisible();
  await expect(inProgress(page)).toContainText("Ninguna.");
  expect(await draftOf(car)).toBeUndefined();
});

test("without scripts, two saves of one step: the choice comes as a page, «Guardar lo mío» then «Usar lo de …»", async ({
  browser,
}) => {
  test.setTimeout(180_000);
  const t = await team("choque");
  const ana = await customer(t, "Ana Ñ Choque");
  const car = await vehicle(t, ana, "BÑT489");
  const page = await as(browser, t.reception);
  await page.route(NO_SCRIPTS, (r) => r.abort());
  await page.goto("/app/recibir?placa=BÑT489");
  await page.getByRole("button", { name: "Sí, es este" }).click();
  await expect(page).toHaveURL(STEP("cliente"));
  await next(page);
  await expect(page).toHaveURL(STEP("reporte"));
  const step3 = page.url();
  const words = (p: Page) =>
    p.getByRole("textbox", { name: "Lo que dice el cliente" });
  const first = await as(browser, t.owner);
  const saveAs = async (p: Page, text: string) => {
    await p.goto(step3);
    // Typed once the page runs (its shortcuts come with it): React puts a filled field's saved text back as it takes over.
    await expect(p.getByText("Toque lo que reporta")).toBeVisible();
    await words(p).fill(text);
    await next(p);
    await expect(p).toHaveURL(STEP("kilometraje"));
  };

  // The owner saves step 3 first; this page, read before, saves over nothing: the choice, as a page.
  await saveAs(first, "Primero.");
  await words(page).fill("Segundo.");
  await next(page);
  await expect(page).toHaveURL(/\/reporte\/conflicto$/);
  await expect(
    heading(page, "Dueña choque guardó este paso antes que usted"),
  ).toBeVisible();
  await expect(page.getByText("Primero.")).toBeVisible();
  await expect(page.getByText("Segundo.")).toBeVisible();
  expect((await draftOf(car)).reported).toBe("Primero.");
  await page.getByRole("button", { name: "Guardar lo mío" }).click();
  await expect(page).toHaveURL(STEP("reporte"));
  await expect(words(page)).toHaveValue("Segundo.");
  expect((await draftOf(car)).reported).toBe("Segundo.");

  // Again, and this time theirs stays: the copy of what was typed goes with the choice.
  await saveAs(first, "Tercero.");
  await words(page).fill("Cuarto.");
  await next(page);
  await expect(page).toHaveURL(/\/reporte\/conflicto$/);
  await page.getByRole("button", { name: /^Usar lo de / }).click();
  await expect(page).toHaveURL(STEP("reporte"));
  await expect(words(page)).toHaveValue("Tercero.");
  expect((await draftOf(car)).reported).toBe("Tercero.");
  const { rows } = await db.query(
    "SELECT count(*)::int AS n FROM reception_conflicts WHERE shop_id = $1",
    [t.shopId],
  );
  expect(rows[0].n).toBe(0);

  // Another step saved meanwhile is no conflict: this step's own save goes through over it, both kept.
  await first.goto(step3.replace(/reporte$/, "cliente"));
  await first.getByText("Lo trae otra persona").click();
  await first
    .getByRole("textbox", { name: "Nombre de quien lo trae" })
    .fill("Pedro Ñ");
  await next(first);
  await expect(first).toHaveURL(STEP("reporte"));
  await words(page).fill("Quinto.");
  await next(page);
  await expect(page).toHaveURL(STEP("kilometraje"));
  expect(await draftOf(car)).toMatchObject({
    brought_by_name: "Pedro Ñ",
    reported: "Quinto.",
  });
});

test("the browser's back, or «Atrás», shows a step as saved: saving it again is no one else's change", async ({
  browser,
}) => {
  test.setTimeout(180_000);
  const t = await team("atras");
  const ana = await customer(t, "Ana Ñ Atrás");
  const car = await vehicle(t, ana, "BÑT489");
  const page = await as(browser, t.reception);
  await page.goto("/app/recibir?placa=BÑT489");
  await page.getByRole("button", { name: "Sí, es este" }).click();
  await expect(page).toHaveURL(STEP("cliente"));
  await next(page);
  await expect(page).toHaveURL(STEP("reporte"));
  const words = page.getByRole("textbox", { name: "Lo que dice el cliente" });
  await words.fill("Primero.");
  await next(page);
  await expect(page).toHaveURL(STEP("kilometraje"));

  await page.goBack();
  await expect(page).toHaveURL(STEP("reporte"));
  await expect(words).toHaveValue("Primero.");
  await words.fill("Segundo.");
  await next(page);
  await expect(page).toHaveURL(STEP("kilometraje"));
  expect((await draftOf(car)).reported).toBe("Segundo.");

  await page.getByRole("link", { name: "Atrás" }).click();
  await expect(page).toHaveURL(STEP("reporte"));
  await expect(words).toHaveValue("Segundo.");
  await words.fill("Tercero.");
  await next(page);
  await expect(page).toHaveURL(STEP("kilometraje"));
  expect((await draftOf(car)).reported).toBe("Tercero.");
});
