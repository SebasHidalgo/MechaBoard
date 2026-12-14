import { randomInt } from "node:crypto";
import type { Browser, Page } from "@playwright/test";
import pg from "pg";
import { createAccount, named, signIn } from "../support/auth";
import { shots } from "../support/shots";
import { shopWithOwner } from "../support/shops";
import { expect, test } from "../support/test";
import { toast } from "../support/toasts";

// The vehicle screens (F2-E, F2-E2; docs/f2.md R4 to R7): new and edit, the plate and its class, the type's catalog, the owner, each role's view, isolation, no scripts.
const NO_SCRIPTS = "**/_next/static/chunks/**/*.js";
const db = new pg.Pool({ connectionString: process.env.DIRECT_URL });
test.afterAll(() => db.end());

const mobile = () => `8${String(randomInt(1_000_000, 9_999_999))}`;
const shown = (d: string) => `${d.slice(0, 4)}-${d.slice(4)}`;
const VEHICLE = /\/app\/vehiculos\/([0-9a-f-]{36})(\?aviso=[\w-]+)?$/;

type Person = { email: string; id: string };
async function person(tag: string, name: string): Promise<Person> {
  const email = `veh-${tag}+${Date.now()}${randomInt(1000)}@mechaboard.test`;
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
async function written<T>(t: Team, sql: string, params: unknown[]) {
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT set_config('app.profile_id', $1, true)", [
      t.owner.id,
    ]);
    const { rows } = await client.query<T & { id: string }>(sql, params);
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

// A Toyota Rush 2020, red, unless told otherwise.
const vehicle = (t: Team, customerId: string, plate: string) =>
  written(
    t,
    `INSERT INTO vehicles (shop_id, customer_id, plate, type, make_id, model_id, year, color)
     VALUES ($1, $2, $3, 'suv', 'toyota', 'toyota-rush', 2020, 'red') RETURNING id`,
    [t.shopId, customerId, plate],
  );

async function as(browser: Browser, who: Person) {
  const page = await (
    await browser.newContext({ viewport: { width: 390, height: 844 } })
  ).newPage();
  await signIn(page, who.email);
  return page;
}

const plate = (page: Page) =>
  page.getByRole("textbox", { name: "Placa", exact: true });
const make = (page: Page) => page.getByRole("combobox", { name: /^Marca/ });
const model = (page: Page) => page.getByRole("combobox", { name: /^Modelo/ });
const option = (page: Page, name: string) =>
  page.getByRole("option", { name, exact: true });
const kindOf = (page: Page) =>
  page.getByRole("combobox", { name: "Tipo de vehículo" });
// The one select: opened, and an option picked (docs/forms.md, "One select").
async function choose(page: Page, field: RegExp | string, name: string) {
  await page
    .getByRole("combobox", { name: field })
    .and(page.locator(":not(select)"))
    .click();
  await page
    .getByRole("listbox", { name: field })
    .getByRole("option", { name, exact: true })
    .click();
}
// The class read from the plate, beside it, under «Otra placa».
const plateClassOf = (page: Page) => page.locator("#plate-class");
// The plate's class, chosen beside it (F2-F): the type's usual ones and «Otra placa».
const classes = (page: Page) =>
  page.getByRole("group", { name: "Clase de placa" });
const plateChoice = (page: Page, name: string) =>
  classes(page).getByRole("radio", { name, exact: true });
const pickClass = (page: Page, name: string) =>
  classes(page).getByText(name, { exact: true }).click();
const save = (page: Page) =>
  page.getByRole("button", { name: "Guardar vehículo" }).click();
const saved = (t: Team, id: string) =>
  db
    .query(
      `SELECT plate, no_plate, type, make_id, make_other, model_id, model_other, year, color, fuel, vin, engine
       FROM vehicles WHERE shop_id = $1 AND id = $2`,
      [t.shopId, id],
    )
    .then((r) => r.rows[0]);
// The misses are the whole app's, for the catalog (R6): found by names no other run uses.
const misses = (names: string[]) =>
  db
    .query(
      `SELECT make_id, make_other, model_other FROM vehicle_catalog_misses
       WHERE make_other = ANY($1) OR model_other = ANY($1)
       ORDER BY make_other NULLS FIRST, model_other`,
      [names],
    )
    .then((r) => r.rows);
const unique = () => String(randomInt(100_000, 999_999));
const idOf = (page: Page) => VEHICLE.exec(new URL(page.url()).pathname)![1];

test("reception adds a car from the catalog and one with «Otra» and «Otro», the plate shaped as typed", async ({
  page,
}) => {
  test.setTimeout(150_000);
  const t = await team("carro");
  const ana = await customer(t, "Ana Ñ Solano");
  const n = unique();
  const [otra, otro, special] = [`Ñandú ${n}`, `Ñ${n}`, `Rush Ñ ${n}`];
  await signIn(page, t.reception.email);
  await page.goto(`/app/clientes/${ana}`);
  await expect(page.getByText("Todavía no tiene vehículos")).toBeVisible();
  await page.getByRole("link", { name: "Agregar vehículo" }).click();
  await expect(page).toHaveURL(`/app/clientes/${ana}/vehiculos/nuevo`);
  await expect(
    page.getByRole("heading", { level: 1, name: "Nuevo vehículo" }),
  ).toBeVisible();

  // The type first (F2-F): the plate and the make wait for it.
  await expect(kindOf(page)).toHaveText("Elija el tipo");
  for (const waiting of [plate(page), make(page)]) {
    await expect(waiting).toBeDisabled();
    await expect(waiting).toHaveAttribute(
      "placeholder",
      "Primero elija el tipo",
    );
  }
  // A car's plate is Particular, chosen already: the focus goes on to the plate, typed any way, shown as it reads (R5).
  await choose(page, "Tipo de vehículo", "Automóvil (sedán o hatchback)");
  await expect(plateChoice(page, "Particular")).toBeChecked();
  await expect(plate(page)).toBeFocused();
  await expect(plateChoice(page, "Otra placa")).not.toBeChecked();
  await plate(page).pressSequentially("bñr 482");
  await expect(plate(page)).toHaveValue("BÑR-482");
  await expect(model(page)).toHaveAttribute(
    "placeholder",
    "Primero elija la marca",
  );
  await make(page).pressSequentially("toyo");
  await option(page, "Toyota").click();
  await expect(make(page)).toHaveValue("Toyota");
  await expect(model(page)).toBeFocused();
  await model(page).pressSequentially("rus");
  await option(page, "Rush").click();
  await page.getByRole("textbox", { name: /^Año/ }).fill("2020");
  await choose(page, /^Color/, "Rojo");
  await expect(
    page.getByRole("combobox", { name: /^Combustible/ }),
  ).toBeFocused();
  await choose(page, /^Combustible/, "Gasolina");
  await page.getByLabel(/^Motor/).fill("1.5 L");
  await shots(page, "vehiculo-nuevo");
  await save(page);
  await expect(page).toHaveURL(VEHICLE);
  await expect(toast(page, "status", "Vehículo agregado.")).toBeVisible();
  await expect(
    page.getByRole("heading", { level: 1, name: "Placa BÑR-482" }),
  ).toBeVisible();
  const data = page.getByRole("region", { name: "Datos" });
  for (const text of ["Toyota", "Rush", "2020", "Rojo", "Gasolina", "1.5 L"])
    await expect(data.getByText(text, { exact: true })).toBeVisible();
  expect(await saved(t, idOf(page))).toMatchObject({
    plate: "BÑR482",
    type: "automobile",
    make_id: "toyota",
    make_other: null,
    model_id: "toyota-rush",
    model_other: null,
    year: 2020,
    color: "red",
    fuel: "gasoline",
  });

  // A make the catalog lacks is «Otra», and its model «Otro»: both kept as typed, and recorded as misses.
  await page.goto(`/app/clientes/${ana}/vehiculos/nuevo`);
  await choose(page, "Tipo de vehículo", "Pickup");
  await pickClass(page, "Otra placa");
  await plate(page).fill("CÑ123456");
  await expect(plate(page)).toHaveValue("CÑ-123456");
  await make(page).fill(otra);
  await option(page, `Otra marca: «${otra}»`).click();
  await expect(make(page)).toHaveAccessibleDescription(
    "No está en la lista: se guarda como «Otra».",
  );
  await model(page).fill(otro);
  await expect(model(page)).toHaveAccessibleDescription(
    "Con una marca que no está en la lista, el modelo se guarda como «Otro».",
  );
  await save(page);
  await expect(page).toHaveURL(VEHICLE);
  await expect(
    page.getByRole("region", { name: "Datos" }).getByText(otra),
  ).toBeVisible();
  expect(await saved(t, idOf(page))).toMatchObject({
    make_id: null,
    make_other: otra,
    model_id: null,
    model_other: otro,
  });

  // And a model the catalog lacks, under a make it has.
  await page.goto(`/app/clientes/${ana}/vehiculos/nuevo`);
  await choose(page, "Tipo de vehículo", "SUV o todoterreno");
  await plate(page).fill("ÑÑ-4821");
  await make(page).fill("toyota");
  await model(page).click();
  await expect(make(page)).toHaveValue("Toyota");
  await model(page).fill(special);
  await option(page, `Otro modelo: «${special}»`).click();
  await save(page);
  await expect(page).toHaveURL(VEHICLE);
  expect(await saved(t, idOf(page))).toMatchObject({
    make_id: "toyota",
    model_id: null,
    model_other: special,
  });
  expect(await misses([otra, otro, special])).toEqual([
    { make_id: "toyota", make_other: null, model_other: special },
    { make_id: null, make_other: otra, model_other: otro },
  ]);

  // The customer's page lists them, each opening its vehicle.
  await page.goto(`/app/clientes/${ana}`);
  const list = page
    .getByRole("region", { name: "Vehículos" })
    .getByRole("list");
  await expect(list.getByRole("link")).toHaveCount(3);
  await list.getByRole("link", { name: /Toyota Rush 2020/ }).click();
  await expect(page).toHaveURL(VEHICLE);
  const car = idOf(page);
  await expect(
    page.getByRole("heading", { level: 1, name: "Placa BÑR-482" }),
  ).toBeVisible();

  // Found by its plate, the row opens the vehicle, not the customer.
  await page.goto(`/app/clientes?q=${encodeURIComponent("bñr 482")}`);
  const row = page.getByRole("link", { name: /Ana Ñ Solano/ });
  await expect(row).toContainText("Por la placa: abre el vehículo");
  await expect(row).toHaveAttribute("href", `/app/vehiculos/${car}`);
  await shots(page, "clientes-placa");
  await row.click();
  await expect(page).toHaveURL(`/app/vehiculos/${car}`);
});

test("reception adds a motorcycle: the makes and models are the motorcycles', «Otro» for one missing", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const t = await team("moto");
  const luis = await customer(t, "Luis Ñ Brenes");
  const trail = `Ñ Trail ${unique()}`;
  await signIn(page, t.reception.email);
  await page.goto(`/app/clientes/${luis}/vehiculos/nuevo`);
  await choose(page, "Tipo de vehículo", "Motocicleta");
  await page.getByText("Sin placa / extranjera").click();
  await page
    .getByRole("textbox", { name: "Identificación del vehículo" })
    .fill("ÑM 4821");
  await make(page).fill("Hon");
  // A reload keeps what was typed and chosen (docs/forms.md, "What's kept when you leave"), the form's own state too.
  await page.waitForTimeout(400);
  await page.reload();
  const free = page.getByRole("textbox", {
    name: "Identificación del vehículo",
  });
  await expect(
    page.getByRole("checkbox", { name: "Sin placa / extranjera" }),
  ).toBeChecked();
  // Shaped as a free identifier: «Sin placa» reached the form, not only the box.
  await expect(free).toHaveValue("ÑM4821");
  // The make waited for the type: it comes back once the type has.
  await expect(kindOf(page)).toHaveText("Motocicleta");
  await expect(make(page)).toHaveValue("Hon");
  // A plate again: the motorcycle's MOT, the digits kept.
  await page.getByText("Sin placa / extranjera").click();
  await expect(plateChoice(page, "Motocicleta")).toBeChecked();
  await expect(plate(page)).toHaveValue("MOT-4821");

  // Yamaha makes only motorcycles: it is offered for one, and goes when the type becomes a car's; a make the catalog lacks stays.
  await make(page).fill("yama");
  await option(page, "Yamaha").click();
  // Another type changes only the prefix (F2-F3): a car's particular plate keeps the digits, and the motorcycle's MOT comes back before them.
  await choose(page, "Tipo de vehículo", "Automóvil (sedán o hatchback)");
  await expect(make(page)).toHaveValue("");
  await expect(plate(page)).toHaveValue("4821");
  await make(page).fill("Ñ Marca Libre");
  await choose(page, "Tipo de vehículo", "Motocicleta");
  await expect(make(page)).toHaveValue("Ñ Marca Libre");
  await expect(plate(page)).toHaveValue("MOT-4821");
  // Honda makes both, and a car of Honda's is not offered.
  await make(page).fill("hond");
  await option(page, "Honda").click();
  await model(page).fill("accord");
  await expect(option(page, "Accord")).toHaveCount(0);
  await model(page).fill("cb160");
  await option(page, "CB160R").click();
  // Another make typed whole, not picked, clears the model; a make half typed keeps it.
  await make(page).fill("Hond");
  await expect(model(page)).toHaveValue("CB160R");
  await make(page).fill("Yamaha");
  await expect(model(page)).toHaveValue("");
  await make(page).fill("hond");
  await option(page, "Honda").click();
  await model(page).fill("cb160");
  await option(page, "CB160R").click();
  await save(page);
  await expect(page).toHaveURL(VEHICLE);
  const first = idOf(page);
  expect(await saved(t, first)).toMatchObject({
    plate: "MOT4821",
    type: "motorcycle",
    make_id: "honda",
    model_id: "honda-cb160r",
  });
  await expect(
    page
      .getByRole("region", { name: "Datos" })
      .getByText("Motocicleta", { exact: true }),
  ).toBeVisible();

  await page.goto(`/app/clientes/${luis}/vehiculos/nuevo`);
  await choose(page, "Tipo de vehículo", "Motocicleta");
  await plate(page).fill("4822");
  await make(page).fill("Yamaha");
  await model(page).fill(trail);
  await save(page);
  await expect(page).toHaveURL(VEHICLE);
  expect(await saved(t, idOf(page))).toMatchObject({
    type: "motorcycle",
    make_id: "yamaha",
    model_id: null,
    model_other: trail,
  });
  expect(await misses([trail])).toEqual([
    { make_id: "yamaha", make_other: null, model_other: trail },
  ]);
});

test("the type gives the plate its class: a fixed prefix, a choice of two, «Otra placa» free with its class read", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const t = await team("clase");
  const ana = await customer(t, "Ana Ñ Clase");
  const moto = await vehicle(t, ana, "BÑR484");
  await db.query(
    "UPDATE vehicles SET type = 'motorcycle', make_id = NULL, model_id = NULL WHERE id = $1",
    [moto],
  );
  await signIn(page, t.reception.email);
  await page.goto(`/app/clientes/${ana}/vehiculos/nuevo`);

  // Motocicleta: MOT, fixed; what is typed goes after it, digits only, and Backspace never takes it.
  await choose(page, "Tipo de vehículo", "Motocicleta");
  await expect(plateChoice(page, "Motocicleta")).toBeChecked();
  await expect(plate(page)).toHaveValue("MOT-");
  await plate(page).pressSequentially("12a3");
  await expect(plate(page)).toHaveValue("MOT-123");
  for (let i = 0; i < 5; i++) await plate(page).press("Backspace");
  await expect(plate(page)).toHaveValue("MOT-");
  await plate(page).press("Home");
  await plate(page).pressSequentially("123456");
  await expect(plate(page)).toHaveValue("MOT-123456");
  await make(page).fill("kawa");
  await option(page, "Kawasaki").click();

  // A pickup is Particular or Carga liviana: none chosen, the plate waits for one, out of the field; the other family's make goes.
  await choose(page, "Tipo de vehículo", "Pickup");
  await expect(classes(page).locator("label")).toHaveText([
    "Particular",
    "Carga liviana",
    "Otra placa",
  ]);
  for (const name of ["Particular", "Carga liviana", "Otra placa"])
    await expect(plateChoice(page, name)).not.toBeChecked();
  await expect(plate(page)).toBeDisabled();
  await expect(plate(page)).toHaveAttribute(
    "placeholder",
    "Primero elija la clase",
  );
  await expect(make(page)).toHaveValue("");
  await expect(plate(page)).toHaveValue("");
  await shots(page, "vehiculo-clase");
  // Chosen, only the prefix changes: MOT's digits come back after CL.
  await pickClass(page, "Carga liviana");
  await expect(plate(page)).toHaveValue("CL-123456");

  // Only the reception's search lists types by the plate (F2-F): here the list is the usual one.
  await kindOf(page).click();
  const list = page.getByRole("listbox", { name: "Tipo de vehículo" });
  await expect(list.getByRole("group", { name: "Según la placa" })).toHaveCount(
    0,
  );
  await list.getByRole("option", { name: "Más tipos" }).click();
  await list
    .getByRole("option", {
      name: "Camión liviano (menos de 8 toneladas)",
      exact: true,
    })
    .click();
  // A class the new type has keeps the plate whole; a long type stays on one line, cut short.
  await expect(plateChoice(page, "Carga liviana")).toBeChecked();
  await expect(plate(page)).toHaveValue("CL-123456");
  await expect(kindOf(page)).toHaveText(
    "Camión liviano (menos de 8 toneladas)",
  );
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    ),
  ).toBe(0);
  // Camión pesado is C: the digits go with it.
  await choose(page, "Tipo de vehículo", "Camión pesado (8 toneladas o más)");
  await expect(plateChoice(page, "Carga pesada")).toBeChecked();
  await expect(plate(page)).toHaveValue("C-123456");

  // «Otra placa»: the field is free, and its class is read from what is typed.
  await pickClass(page, "Otra placa");
  await expect(plate(page)).toHaveValue("C-123456");
  await expect(plateClassOf(page)).toHaveText("Clase: Carga pesada");
  await plate(page).fill("TSJ 1234");
  await expect(plateClassOf(page)).toHaveText("Clase: Taxi");
  await plate(page).fill("SJB 1234");
  await expect(plateClassOf(page)).toHaveText("Clase: Autobús");
  // A bus: the provinces' bus classes first, then Particular, then «Otra placa»; SJB takes the plate's digits.
  await choose(page, "Tipo de vehículo", "Autobús (más de 44 pasajeros)");
  await expect(classes(page).locator("label")).toHaveText([
    ...["SJB", "AB", "HB", "CB", "PB", "LB", "GB"],
    "Particular",
    "Otra placa",
  ]);
  await expect(plateChoice(page, "SJB, San José")).toBeChecked();
  await expect(plate(page)).toHaveValue("SJB-1234");
  await expect(plateChoice(page, "PB, Puntarenas")).toBeVisible();
  await pickClass(page, "PB");
  await expect(plate(page)).toHaveValue("PB-1234");
  await pickClass(page, "Otra placa");
  await plate(page).fill("TSJ 1234");
  // A taxi plate is kept through another type; in Carga liviana it stays whole after CL, said at the field until it fits.
  await choose(
    page,
    "Tipo de vehículo",
    "Camión liviano (menos de 8 toneladas)",
  );
  await expect(plateChoice(page, "Otra placa")).toBeChecked();
  await expect(plate(page)).toHaveValue("TSJ-1234");
  await pickClass(page, "Carga liviana");
  await expect(plate(page)).toHaveValue("CL-TSJ1234");
  await expect(plate(page)).toHaveAttribute("aria-invalid", "true");
  await expect(plate(page)).toHaveAccessibleDescription(
    "Después de «CL-» van solo números. Si la placa es de otra clase, elija «Otra placa».",
  );
  await plate(page).fill("CL-123456");
  await expect(plate(page)).not.toHaveAttribute("aria-invalid", "true");
  await make(page).fill("isu");
  await option(page, "Isuzu").click();
  await model(page).fill("elf");
  await option(page, "Elf").click();
  await page.getByRole("button", { name: "Elegir el año" }).click();
  await expect(
    page.getByRole("dialog", { name: "Elegir el año" }),
  ).toBeVisible();
  await shots(page, "vehiculo-anio");
  await page.keyboard.press("Escape");
  await save(page);
  await expect(page).toHaveURL(VEHICLE);
  expect(await saved(t, idOf(page))).toMatchObject({
    plate: "CL123456",
    type: "light_truck",
    make_id: "isuzu",
    model_id: "isuzu-elf",
  });
  const data = page.getByRole("region", { name: "Datos" });
  await expect(data.getByText("Camión liviano", { exact: true })).toBeVisible();
  await expect(data.getByText("Clase: Carga liviana")).toBeVisible();

  // Editing: a stored plate whose class the type lacks shows as «Otra placa», whole.
  await page.goto(`/app/vehiculos/${moto}/editar`);
  await expect(plateChoice(page, "Otra placa")).toBeChecked();
  await expect(plate(page)).toHaveValue("BÑR-484");
  await expect(plateClassOf(page)).toHaveText("Clase: Particular");
});

test("a repeated plate is found while typing, «Ver ese vehículo» opens it, and «Sin placa» takes the problem away", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const t = await team("repe");
  const ana = await customer(t, "Ana Ñ Repetida");
  const luis = await customer(t, "Luis Ñ Nuevo");
  const taken = await vehicle(t, ana, "BÑR482");
  await signIn(page, t.reception.email);
  await page.goto(`/app/clientes/${luis}/vehiculos/nuevo`);
  await choose(page, "Tipo de vehículo", "Pickup");
  await pickClass(page, "Particular");
  await plate(page).pressSequentially("bñr482");
  await expect(plate(page)).toHaveAccessibleDescription(
    /Ya existe un vehículo con esta placa: Toyota Rush 2020 · Rojo, de Ana Ñ Repetida\./,
  );
  await expect(plate(page)).toHaveAttribute("aria-invalid", "true");

  // A free identifier is no plate: the same letters are not a repeat.
  await page.getByText("Sin placa / extranjera").click();
  await expect(
    page.getByRole("textbox", { name: "Identificación del vehículo" }),
  ).not.toHaveAttribute("aria-invalid", "true");
  await page.getByText("Sin placa / extranjera").click();
  await expect(plate(page)).toHaveAccessibleDescription(
    /Ya existe un vehículo con esta placa/,
  );

  // Saved anyway, the server refuses it at the same field.
  await save(page);
  await expect(plate(page)).toHaveAccessibleDescription(
    /Ya existe un vehículo con esta placa: Toyota Rush 2020 · Rojo, de Ana Ñ Repetida\./,
  );
  await page.getByRole("link", { name: "Ver ese vehículo" }).click();
  await expect(page).toHaveURL(`/app/vehiculos/${taken}`);
  const { rows } = await db.query(
    "SELECT count(*)::int AS n FROM vehicles WHERE shop_id = $1",
    [t.shopId],
  );
  expect(rows[0].n).toBe(1);
});

test("the owner edits a vehicle, and its trail says what changed", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const t = await team("edita");
  const ana = await customer(t, "Ana Ñ Edita");
  const id = await vehicle(t, ana, "BÑR483");
  await signIn(page, t.owner.email);
  await page.goto(`/app/vehiculos/${id}`);
  await page.getByRole("link", { name: "Editar vehículo" }).click();
  await expect(page).toHaveURL(`/app/vehiculos/${id}/editar`);
  await expect(plate(page)).toHaveValue("BÑR-483");
  await expect(plateChoice(page, "Particular")).toBeChecked();
  await expect(make(page)).toHaveValue("Toyota");
  await expect(model(page)).toHaveValue("Rush");
  await shots(page, "vehiculo-editar");
  await expect(kindOf(page)).toHaveText("SUV o todoterreno");
  await expect(page.getByRole("combobox", { name: /^Color/ })).toHaveText(
    "Rojo",
  );
  await page.getByRole("textbox", { name: /^Año/ }).fill("2021");
  await choose(page, /^Color/, "Azul");
  await page.getByLabel(/^VIN/).pressSequentially("jtdbr32e720012345");
  await expect(page.getByLabel(/^VIN/)).toHaveValue("JTDBR32E720012345");
  await page.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(page).toHaveURL(`/app/vehiculos/${id}`);
  await expect(toast(page, "status", "Cambios guardados.")).toBeVisible();
  const data = page.getByRole("region", { name: "Datos" });
  for (const text of ["2021", "Azul", "JTDBR32E720012345"])
    await expect(data.getByText(text, { exact: true })).toBeVisible();
  const trail = page.getByRole("region", { name: "Historial" });
  await expect(
    trail.getByText("Dueña edita cambió el año, el color y el VIN."),
  ).toBeVisible();
  await expect(
    trail.getByText("Dueña edita agregó el vehículo a Ana Ñ Edita."),
  ).toBeVisible();
  expect(await saved(t, id)).toMatchObject({
    year: 2021,
    color: "blue",
    vin: "JTDBR32E720012345",
  });
});

test("changing the owner moves the vehicle, and both owners' trails and the vehicle's say so", async ({
  browser,
}) => {
  test.setTimeout(150_000);
  const t = await team("dueno");
  const ana = await customer(t, "Ana Ñ Vende");
  const luis = await customer(t, "Ana Ñ Compra");
  const id = await vehicle(t, ana, "BÑR484");
  const page = await as(browser, t.reception);
  await page.goto(`/app/vehiculos/${id}`);
  await expect(
    page.getByText("No ha cambiado de dueño desde que está en el taller."),
  ).toBeVisible();
  await page.getByRole("link", { name: "Cambiar dueño" }).click();
  await expect(page).toHaveURL(`/app/vehiculos/${id}/dueno`);
  await expect(
    page.getByText("Placa BÑR-484, ahora de Ana Ñ Vende."),
  ).toBeVisible();
  // Typed until the address follows: typing before the page's scripts searches only on «Buscar».
  const search = page.getByLabel("Buscar al nuevo dueño");
  const found = page.getByRole("list", { name: "Clientes encontrados" });
  // An identification only on «Buscar» (F2-F3): typed, the box says so and finds no one by it.
  const cedula = `1${randomInt(10_000_000, 99_999_999)}`;
  await written(
    t,
    "UPDATE customers SET id_type = 'cedula_fisica', id_number = $2 WHERE id = $1 RETURNING id",
    [luis, cedula],
  );
  await expect(async () => {
    await search.fill("");
    await search.fill(cedula);
    await expect(page).toHaveURL(new RegExp(`\\?q=${cedula}$`), {
      timeout: 1000,
    });
  }).toPass({ timeout: 20_000 });
  await expect(page.getByText(`Nadie con «${cedula}».`)).toBeVisible();
  await expect(search).toHaveAccessibleDescription(
    /Toque Buscar para buscar por cédula\./,
  );
  await page.getByRole("button", { name: "Buscar", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`\\?q=${cedula}&buscar=1$`));
  await expect(
    found.getByRole("button", { name: /Ana Ñ Compra/ }),
  ).toBeVisible();
  await expect(search).not.toHaveAccessibleDescription(
    /Toque Buscar para buscar por cédula\./,
  );
  await expect(async () => {
    await search.fill("");
    await search.fill("ana");
    await expect(page).toHaveURL(/\?q=ana$/, { timeout: 1000 });
  }).toPass({ timeout: 20_000 });
  // The current owner is listed, but cannot be chosen.
  await expect(
    found.getByRole("listitem").filter({ hasText: "Ana Ñ Vende" }),
  ).toContainText("Es el dueño ahora");
  await expect(found.getByRole("button", { name: /Ana Ñ Vende/ })).toHaveCount(
    0,
  );
  await page.getByRole("button", { name: "Cambiar dueño" }).click();
  await expect(search).toHaveAccessibleDescription(
    /^Elija el cliente que queda como dueño\./,
  );
  await shots(page, "vehiculo-dueno");
  await found.getByRole("button", { name: /Ana Ñ Compra/ }).click();
  await page.getByRole("button", { name: "Cambiar dueño" }).click();
  await expect(page).toHaveURL(`/app/vehiculos/${id}`);
  await expect(toast(page, "status", "Dueño cambiado.")).toBeVisible();
  const owner = page.getByRole("region", { name: "Dueño" });
  await expect(owner.getByRole("link", { name: "Ana Ñ Compra" })).toBeVisible();
  const former = page.getByRole("region", { name: "Dueños anteriores" });
  await expect(former.getByRole("link", { name: "Ana Ñ Vende" })).toBeVisible();
  const { rows } = await db.query(
    "SELECT customer_id FROM vehicles WHERE id = $1",
    [id],
  );
  expect(rows).toEqual([{ customer_id: luis }]);

  // The owner reads the three trails.
  const boss = await as(browser, t.owner);
  await boss.goto(`/app/vehiculos/${id}`);
  await expect(
    boss
      .getByRole("region", { name: "Historial" })
      .getByText(
        "Recepción dueno cambió el dueño: de Ana Ñ Vende a Ana Ñ Compra.",
      ),
  ).toBeVisible();
  await shots(boss, "vehiculo-pagina");
  await boss.goto(`/app/clientes/${ana}`);
  await expect(
    boss.getByText(
      "Recepción dueno le pasó el vehículo BÑR-484 a Ana Ñ Compra.",
    ),
  ).toBeVisible();
  await expect(
    boss
      .getByRole("region", { name: "Vehículos" })
      .getByRole("list")
      .getByRole("link"),
  ).toHaveCount(0);
  await boss.goto(`/app/clientes/${luis}`);
  await expect(
    boss.getByText(
      "Recepción dueno le pasó a este cliente el vehículo BÑR-484, que era de Ana Ñ Vende.",
    ),
  ).toBeVisible();
  await expect(
    boss
      .getByRole("region", { name: "Vehículos" })
      .getByRole("list")
      .getByRole("link"),
  ).toHaveCount(1);
  await shots(boss, "cliente-vehiculos");

  // F2-E2, Group 4: each name links to its page; a member to their row in Equipo, for the roles that see it.
  const links = (p: Page) =>
    p
      .getByRole("region", { name: "Historial" })
      .getByRole("link")
      .evaluateAll((all) =>
        all.map((a) => [a.textContent, a.getAttribute("href")]),
      );
  const equipo = (id: string) => `/app/ajustes/equipo#persona-${id}`;
  await boss.goto(`/app/clientes/${ana}`);
  expect(await links(boss)).toEqual(
    expect.arrayContaining([
      ["Recepción dueno", equipo(t.reception.id)],
      ["BÑR-484", `/app/vehiculos/${id}`],
      ["Ana Ñ Compra", `/app/clientes/${luis}`],
      ["Dueña dueno", equipo(t.owner.id)],
    ]),
  );
  const admin = await person("dueno-a", "Administra dueno");
  await db.query(
    "INSERT INTO memberships (shop_id, profile_id, role) VALUES ($1, $2, 'admin')",
    [t.shopId, admin.id],
  );
  const second = await as(browser, admin);
  await second.goto(`/app/vehiculos/${id}`);
  expect(await links(second)).toEqual([
    ["Recepción dueno", equipo(t.reception.id)],
    ["Ana Ñ Vende", `/app/clientes/${ana}`],
    ["Ana Ñ Compra", `/app/clientes/${luis}`],
    ["Dueña dueno", equipo(t.owner.id)],
    ["Ana Ñ Vende", `/app/clientes/${ana}`],
  ]);
  // One who left and an erased customer are plain text: no page to open.
  await db.query(
    "DELETE FROM memberships WHERE shop_id = $1 AND profile_id = $2",
    [t.shopId, t.reception.id],
  );
  await written(
    t,
    "UPDATE customers SET erased_at = now() WHERE id = $1 RETURNING id",
    [ana],
  );
  await second.reload();
  await expect(
    second
      .getByRole("region", { name: "Historial" })
      .getByText(
        "Alguien que ya no está cambió el dueño: de un cliente borrado a Ana Ñ Compra.",
      ),
  ).toBeVisible();
  expect(await links(second)).toEqual([
    ["Ana Ñ Compra", `/app/clientes/${luis}`],
    ["Dueña dueno", equipo(t.owner.id)],
  ]);
  // The member's row, marked by the address; without scripts too.
  await second
    .getByRole("region", { name: "Historial" })
    .getByRole("link", { name: "Dueña dueno" })
    .click();
  await expect(second).toHaveURL(equipo(t.owner.id));
  await expect(second.locator("li:target")).toContainText("Dueña dueno");
  await expect(second.locator("li:target")).toHaveCSS("box-shadow", /inset/);
  await shots(second, "equipo-fila-marcada");
  await boss.route(NO_SCRIPTS, (r) => r.abort());
  await boss.goto(`/app/vehiculos/${id}`);
  await boss
    .getByRole("region", { name: "Historial" })
    .getByRole("link", { name: "Ana Ñ Compra" })
    .click();
  await expect(boss).toHaveURL(`/app/clientes/${luis}`);
  await boss
    .getByRole("region", { name: "Historial" })
    .getByRole("link", { name: "Dueña dueno" })
    .first()
    .click();
  await expect(boss.locator("li:target")).toContainText("Dueña dueno");
});

test("each role's view of a vehicle: the owner everything, reception no trail, a mechanic the vehicle without contacts or actions", async ({
  browser,
}) => {
  test.setTimeout(150_000);
  const t = await team("roles");
  const number = mobile();
  const ana = await customer(t, "Ana Ñ Roles", number);
  const id = await vehicle(t, ana, "BÑR485");

  const owner = await as(browser, t.owner);
  await owner.goto(`/app/vehiculos/${id}`);
  await expect(owner.getByText(shown(number))).toBeVisible();
  await expect(owner.getByRole("link", { name: "WhatsApp" })).toBeVisible();
  await expect(
    owner.getByRole("link", { name: "Editar vehículo" }),
  ).toBeVisible();
  await expect(
    owner.getByRole("link", { name: "Cambiar dueño" }),
  ).toBeVisible();
  await expect(owner.getByRole("heading", { name: "Historial" })).toBeVisible();

  const reception = await as(browser, t.reception);
  await reception.goto(`/app/vehiculos/${id}`);
  await expect(reception.getByText(shown(number))).toBeVisible();
  await expect(
    reception.getByRole("link", { name: "Editar vehículo" }),
  ).toBeVisible();
  await expect(
    reception.getByRole("link", { name: "Cambiar dueño" }),
  ).toBeVisible();
  await expect(
    reception.getByRole("heading", { name: "Historial" }),
  ).toHaveCount(0);

  // The vehicle and its owner's name, never a contact, nor an action, nor the trail (R12).
  const mechanic = await as(browser, t.mechanic);
  await mechanic.goto(`/app/vehiculos/${id}`);
  await expect(
    mechanic.getByRole("heading", { level: 1, name: "Placa BÑR-485" }),
  ).toBeVisible();
  await expect(
    mechanic.getByRole("region", { name: "Datos" }).getByText("Rush"),
  ).toBeVisible();
  await expect(
    mechanic.getByRole("region", { name: "Dueño" }).getByText("Ana Ñ Roles"),
  ).toBeVisible();
  await expect(
    mechanic.getByText(/Los datos de contacto son para/),
  ).toBeVisible();
  await expect(mechanic.getByText(shown(number))).toHaveCount(0);
  for (const name of ["Editar vehículo", "Cambiar dueño", "WhatsApp", "Llamar"])
    await expect(mechanic.getByRole("link", { name })).toHaveCount(0);
  await expect(
    mechanic.getByRole("heading", { name: "Historial" }),
  ).toHaveCount(0);
  await shots(mechanic, "vehiculo-mecanico");
  // The customer's page names its vehicles for a mechanic, without «Agregar vehículo».
  await mechanic.goto(`/app/clientes/${ana}`);
  await expect(
    mechanic
      .getByRole("region", { name: "Vehículos" })
      .getByRole("list")
      .getByRole("link"),
  ).toHaveCount(1);
  await expect(
    mechanic.getByRole("link", { name: "Agregar vehículo" }),
  ).toHaveCount(0);
  for (const path of [
    `/app/clientes/${ana}/vehiculos/nuevo`,
    `/app/vehiculos/${id}/editar`,
    `/app/vehiculos/${id}/dueno`,
  ]) {
    await mechanic.goto(path);
    await expect(mechanic.getByText(/Clientes es para Dueño/)).toBeVisible();
    await expect(plate(mechanic)).toHaveCount(0);
  }
});

test("another shop's vehicles stay out of reach through the screens, and its server refuses forged forms", async ({
  browser,
}) => {
  test.setTimeout(150_000);
  const a = await team("isla-a");
  const b = await team("isla-b");
  const anaA = await customer(a, "Ana Ñ Ajena");
  const theirs = await vehicle(a, anaA, "BÑR486");
  const luisB = await customer(b, "Luis Ñ Propio");
  const ours = await vehicle(b, luisB, "BÑR487");
  const page = await as(browser, b.owner);
  for (const path of [
    `/app/vehiculos/${theirs}`,
    `/app/vehiculos/${theirs}/editar`,
    `/app/vehiculos/${theirs}/dueno`,
    `/app/clientes/${anaA}/vehiculos/nuevo`,
  ]) {
    await page.goto(path);
    await expect(page.getByText("No encontramos esa página")).toBeVisible();
  }
  await page.goto("/app/clientes?q=bñr486");
  await expect(page.getByText("Nadie con «bñr486»")).toBeVisible();

  // The other shop's plate is free here: plates are unique per shop.
  await page.goto(`/app/clientes/${luisB}/vehiculos/nuevo`);
  await choose(page, "Tipo de vehículo", "SUV o todoterreno");
  await plate(page).pressSequentially("bñr486");
  await plate(page).blur();
  await save(page);
  await expect(page).toHaveURL(VEHICLE);
  await expect(toast(page, "status", "Vehículo agregado.")).toBeVisible();

  // This shop's own edit form, sent with the other shop's vehicle: the screen cannot stop it.
  await page.goto(`/app/vehiculos/${ours}/editar`);
  await page
    .locator("form", {
      has: page.getByRole("button", { name: "Guardar cambios" }),
    })
    .evaluate((form, id) => {
      form.addEventListener("formdata", (e) =>
        (e as FormDataEvent).formData.set("vehicleId", id),
      );
    }, theirs);
  await page.getByRole("textbox", { name: /^Año/ }).fill("1999");
  await page.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(
    toast(page, "alert", "Ese vehículo ya no está en el taller."),
  ).toBeVisible();

  // And the owner change, naming the other shop's customer.
  await page.goto(`/app/vehiculos/${ours}/dueno?q=luis`);
  await page
    .locator("form", {
      has: page.getByRole("button", { name: "Cambiar dueño" }),
    })
    .evaluate((form, id) => {
      form.addEventListener("formdata", (e) =>
        (e as FormDataEvent).formData.set("ownerId", id),
      );
    }, anaA);
  await page.getByRole("button", { name: "Cambiar dueño" }).click();
  await expect(
    page.getByRole("searchbox", { name: "Buscar al nuevo dueño" }),
  ).toHaveAccessibleDescription(/^Ese cliente ya no está en el taller\./);
  const { rows } = await db.query(
    "SELECT id, customer_id, year FROM vehicles WHERE id = ANY($1::uuid[]) ORDER BY plate",
    [[theirs, ours]],
  );
  expect(rows).toEqual([
    { id: theirs, customer_id: anaA, year: 2020 },
    { id: ours, customer_id: luisB, year: 2020 },
  ]);
});

test("without scripts: a new vehicle with make and model typed, a repeated plate, an edit and an owner change", async ({
  page,
}) => {
  test.setTimeout(150_000);
  const t = await team("sin");
  const ana = await customer(t, "Ana Ñ Sin Guion");
  const luis = await customer(t, "Luis Ñ Sin Guion");
  const taken = await vehicle(t, luis, "BÑR488");
  await signIn(page, t.reception.email);
  await page.route(NO_SCRIPTS, (r) => r.abort());

  // The makes are the browser's own suggestions; typed in any case, the catalog's names are found.
  await page.goto(`/app/clientes/${ana}/vehiculos/nuevo`);
  await expect(page.locator("datalist#make-native option")).not.toHaveCount(0);
  // One plain plate field, before the type: no class to choose, nothing waits.
  await expect(page.getByRole("radio")).toHaveCount(0);
  await plate(page).fill("bñr 489");
  await page.getByLabel("Tipo de vehículo").selectOption("suv");
  await make(page).fill("TOYOTA");
  await model(page).fill("rush");
  await page.getByLabel(/^Año/).fill("2019");
  await save(page);
  await expect(page).toHaveURL(
    /\/app\/vehiculos\/[0-9a-f-]{36}\?aviso=vehiculo-agregado$/,
  );
  await expect(
    page.getByRole("heading", { level: 1, name: "Placa BÑR-489" }),
  ).toBeVisible();
  const id = idOf(page);
  expect(await saved(t, id)).toMatchObject({
    plate: "BÑR489",
    make_id: "toyota",
    model_id: "toyota-rush",
    year: 2019,
  });

  // A repeat comes back at its field, with the vehicle that has it.
  await page.goto(`/app/clientes/${ana}/vehiculos/nuevo`);
  await plate(page).fill("BÑR-488");
  await page.getByLabel("Tipo de vehículo").selectOption("automobile");
  await make(page).fill("Marca Ñ Rara");
  await save(page);
  await expect(page).toHaveURL(
    new RegExp(`/app/clientes/${ana}/vehiculos/nuevo\\?respuesta=[\\w-]+$`),
  );
  await expect(plate(page)).toHaveAccessibleDescription(
    /Ya existe un vehículo con esta placa: Toyota Rush 2020 · Rojo, de Luis Ñ Sin Guion\./,
  );
  await expect(
    page.getByRole("link", { name: "Ver ese vehículo" }),
  ).toHaveAttribute("href", `/app/vehiculos/${taken}`);

  // «Otra»: a make the catalog lacks is saved as typed.
  await plate(page).fill("ÑÑ 9");
  await page.getByLabel("Tipo de vehículo").selectOption("automobile");
  await make(page).fill("Marca Ñ Rara");
  await model(page).fill("Modelo Ñ");
  await save(page);
  await expect(page).toHaveURL(/\?aviso=vehiculo-agregado$/);
  expect(await saved(t, idOf(page))).toMatchObject({
    plate: "ÑÑ9",
    make_id: null,
    make_other: "Marca Ñ Rara",
    model_other: "Modelo Ñ",
  });

  // «Sin placa»: a free identifier as long as a VIN goes whole, before the scripts too.
  await page.goto(`/app/clientes/${ana}/vehiculos/nuevo`);
  await page.getByText("Sin placa / extranjera").click();
  await page
    .getByRole("textbox", { name: "Identificación del vehículo" })
    .fill("ÑTDBR32E720012345");
  await page.getByLabel("Tipo de vehículo").selectOption("special_equipment");
  await save(page);
  await expect(page).toHaveURL(/\?aviso=vehiculo-agregado$/);
  expect(await saved(t, idOf(page))).toMatchObject({
    plate: "ÑTDBR32E720012345",
    no_plate: true,
  });

  await page.goto(`/app/vehiculos/${id}/editar`);
  await page.getByLabel(/^Año/).fill("2018");
  await page.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(page).toHaveURL(`/app/vehiculos/${id}?aviso=vehiculo-guardado`);
  await expect(
    page.getByRole("region", { name: "Datos" }).getByText("2018"),
  ).toBeVisible();

  await page.getByRole("link", { name: "Cambiar dueño" }).click();
  await page.getByLabel("Buscar al nuevo dueño").fill("luis");
  await page.getByRole("button", { name: "Buscar" }).click();
  await expect(page).toHaveURL(`/app/vehiculos/${id}/dueno?q=luis&buscar=1`);
  await page.getByRole("link", { name: /Luis Ñ Sin Guion/ }).click();
  await expect(page).toHaveURL(
    new RegExp(`/app/vehiculos/${id}/dueno\\?dueno=[0-9a-f-]{36}$`),
  );
  await page.getByRole("button", { name: "Cambiar dueño" }).click();
  await expect(page).toHaveURL(`/app/vehiculos/${id}?aviso=dueno-cambiado`);
  await expect(
    page
      .getByRole("region", { name: "Dueño" })
      .getByRole("link", { name: "Luis Ñ Sin Guion" }),
  ).toBeVisible();
});
