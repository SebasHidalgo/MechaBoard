import type { Browser, BrowserContext, Page } from "@playwright/test";
import pg from "pg";
import { createAccount, named, signIn } from "../support/auth";
import { shots } from "../support/shots";
import { shopWithOwner } from "../support/shops";
import { expect, test } from "../support/test";
import { toast } from "../support/toasts";
import { fisica, mobile, serial, stamp } from "../support/unique";

// The vehicle screens (F2-E, F2-E2; docs/f2.md R4 to R7): new and edit, the plate and the type, the type's catalog, the owner, each role's view, isolation, no scripts.
const NO_SCRIPTS = "**/_next/static/chunks/**/*.js";
const db = new pg.Pool({ connectionString: process.env.DIRECT_URL });
test.afterAll(() => db.end());

const shown = (d: string) => `${d.slice(0, 4)}-${d.slice(4)}`;
const VEHICLE = /\/app\/vehiculos\/([0-9a-f-]{36})(\?aviso=[\w-]+)?$/;

type Person = { email: string; id: string };
async function person(tag: string, name: string): Promise<Person> {
  const email = `veh-${tag}+${stamp()}@mechaboard.test`;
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

// A Toyota Rush 2020, red, unless told otherwise.
const vehicle = (t: Team, customerId: string, plate: string) =>
  written(
    t,
    `INSERT INTO vehicles (shop_id, customer_id, plate, type, make_id, model_id, year, color)
     VALUES ($1, $2, $3, 'suv', 'toyota', 'toyota-rush', 2020, 'red') RETURNING id`,
    [t.shopId, customerId, plate],
  );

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
// A type from the whole list, «Más tipos» opened when it is one of them.
async function pickType(page: Page, name: string) {
  await kindOf(page).and(page.locator(":not(select)")).click();
  const list = page.getByRole("listbox", { name: "Tipo de vehículo" });
  const found = list.getByRole("option", { name, exact: true });
  if (!(await found.isVisible()))
    await list.getByRole("option", { name: "Más tipos" }).click();
  await found.click();
}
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
const idOf = (page: Page) => VEHICLE.exec(new URL(page.url()).pathname)![1];

test("reception adds a car from the catalog and one with «Otra» and «Otro», the plate shaped as typed", async ({
  page,
}) => {
  const t = await team("carro");
  const ana = await customer(t, "Ana Ñ Solano");
  const n = serial();
  const [otra, otro, special] = [`Ñandú ${n}`, `Ñ${n}`, `Rush Ñ ${n}`];
  await signIn(page, t.reception.email);
  await page.goto(`/app/clientes/${ana}`);
  await expect(page.getByText("Todavía no tiene vehículos")).toBeVisible();
  await page.getByRole("link", { name: "Agregar vehículo" }).click();
  await expect(page).toHaveURL(`/app/clientes/${ana}/vehiculos/nuevo`);
  await expect(
    page.getByRole("heading", { level: 1, name: "Nuevo vehículo" }),
  ).toBeVisible();

  // The plate typed any way, shown as it reads (R5); the make waits for the type.
  await expect(kindOf(page)).toHaveText("Elija el tipo");
  await expect(make(page)).toBeDisabled();
  await expect(make(page)).toHaveAttribute(
    "placeholder",
    "Primero elija el tipo",
  );
  await plate(page).pressSequentially("bñr 482");
  await expect(plate(page)).toHaveValue("BÑR-482");
  await choose(page, "Tipo de vehículo", "Automóvil (sedán o hatchback)");
  await expect(model(page)).toHaveAttribute(
    "placeholder",
    "Primero elija la marca",
  );
  await make(page).pressSequentially("toyo");
  await option(page, "Toyota").click();
  await expect(make(page)).toHaveValue("Toyota");
  await expect(model(page)).toBeFocused();
  await model(page).pressSequentially("coro");
  await option(page, "Corolla").click();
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
  for (const text of ["Toyota", "Corolla", "2020", "Rojo", "Gasolina", "1.5 L"])
    await expect(data.getByText(text, { exact: true })).toBeVisible();
  expect(await saved(t, idOf(page))).toMatchObject({
    plate: "BÑR482",
    type: "automobile",
    make_id: "toyota",
    make_other: null,
    model_id: "toyota-corolla",
    model_other: null,
    year: 2020,
    color: "red",
    fuel: "gasoline",
  });

  // A make the catalog lacks is «Otra», and its model «Otro»: both kept as typed, and recorded as misses.
  await page.goto(`/app/clientes/${ana}/vehiculos/nuevo`);
  await choose(page, "Tipo de vehículo", "Pickup");
  await plate(page).fill("CÑ123456");
  await expect(plate(page)).toHaveValue("CÑ-123456");
  await make(page).fill(otra);
  await option(page, `Otra marca: «${otra}»`).click();
  await expect(make(page)).toHaveAccessibleDescription(
    "No está en la lista: se guarda como «Otra». La revisamos para sumarla a la lista.",
  );
  await model(page).fill(otro);
  await expect(model(page)).toHaveAccessibleDescription(
    "Con una marca que no está en la lista, el modelo se guarda como «Otro». Lo revisamos para sumarlo a la lista.",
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
  await list.getByRole("link", { name: /Toyota Corolla 2020/ }).click();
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
  const t = await team("moto");
  const luis = await customer(t, "Luis Ñ Brenes");
  const trail = `Ñ Trail ${serial()}`;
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
  // A plate again, shaped as one; the person writes it whole, its letters included (F2-F4).
  await page.getByText("Sin placa / extranjera").click();
  await expect(plate(page)).toHaveValue("ÑM-4821");
  await plate(page).fill("mot 4821");
  await expect(plate(page)).toHaveValue("MOT-4821");

  // Yamaha makes no car: it is offered for a motorcycle, and goes, said, when the type becomes a car; a make the catalog lacks stays; the plate never moves.
  await make(page).fill("yama");
  await option(page, "Yamaha").click();
  await choose(page, "Tipo de vehículo", "Automóvil (sedán o hatchback)");
  await expect(
    toast(
      page,
      "status",
      "Se quitó la marca: «Yamaha» no tiene modelos de tipo «Automóvil».",
      "info",
    ),
  ).toBeVisible();
  await expect(make(page)).toHaveValue("");
  await expect(plate(page)).toHaveValue("MOT-4821");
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
  await plate(page).fill("MOT-4822");
  await make(page).fill("Yamaha");
  // Its list closed first, as a person leaves it: a WebKit fill racing the closing list once lost the model on CI (F2-I2).
  await make(page).press("Escape");
  await expect(make(page)).toHaveAttribute("aria-expanded", "false");
  await model(page).fill(trail);
  await expect(model(page)).toHaveValue(trail);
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

test("the plate and the type are independent: the whole plate as written, an example by type, no prefix and no class", async ({
  page,
}) => {
  const t = await team("placa");
  const ana = await customer(t, "Ana Ñ Placa");
  await signIn(page, t.reception.email);
  await page.goto(`/app/clientes/${ana}/vehiculos/nuevo`);

  // The plate first, enabled from the start, with what to write; the type a select of its own.
  await expect(plate(page)).toBeEnabled();
  await expect(plate(page)).toHaveValue("");
  await expect(plate(page)).toHaveAttribute("placeholder", "Ej.: ABC-123");
  await expect(plate(page)).toHaveAccessibleDescription(
    "Escríbala completa, como está en la placa, con sus letras.",
  );
  await expect(kindOf(page)).toHaveText("Elija el tipo");
  // Nothing is left of the classes (F2-F4): no choice beside the plate, no class read, no «Otra placa».
  await expect(page.getByRole("group", { name: "Clase de placa" })).toHaveCount(
    0,
  );
  await expect(page.getByText("Otra placa")).toHaveCount(0);

  // Written whole, letters included; no type moves or refuses it, only its example follows the type.
  await plate(page).pressSequentially("mot123456");
  await expect(plate(page)).toHaveValue("MOT-123456");
  for (const [type, example] of [
    ["Motocicleta", "Ej.: MOT-123456"],
    ["Bicimoto (hasta 50 cc)", "Ej.: BM-123456"],
    ["Camión liviano (menos de 8 toneladas)", "Ej.: CL-123456"],
    ["Camión pesado (8 toneladas o más)", "Ej.: C-123456"],
    ["Cabezal (jala un semirremolque)", "Ej.: C-123456"],
    ["Autobús (más de 44 pasajeros)", "Ej.: ABC-123"],
    ["Pickup", "Ej.: ABC-123"],
  ]) {
    await pickType(page, type);
    await expect(plate(page)).toHaveAttribute("placeholder", example);
    await expect(plate(page)).toHaveValue("MOT-123456");
    await expect(plate(page)).not.toHaveAttribute("aria-invalid", "true");
  }
  // The type's list is the usual one: no plate suggests a type.
  await kindOf(page).click();
  await expect(
    page
      .getByRole("listbox", { name: "Tipo de vehículo" })
      .getByRole("group", { name: "Según la placa" }),
  ).toHaveCount(0);
  await page.keyboard.press("Escape");
  await shots(page, "vehiculo-placa");

  // A taxi's plate under a car's type, saved as written; the vehicle's page shows the plate alone.
  await plate(page).fill("tsj 1234");
  await expect(plate(page)).toHaveValue("TSJ-1234");
  await pickType(page, "Automóvil (sedán o hatchback)");
  await make(page).fill("toyo");
  await option(page, "Toyota").click();
  await page.getByRole("button", { name: "Elegir el año" }).click();
  await expect(
    page.getByRole("dialog", { name: "Elegir el año" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await save(page);
  await expect(page).toHaveURL(VEHICLE);
  expect(await saved(t, idOf(page))).toMatchObject({
    plate: "TSJ1234",
    type: "automobile",
    make_id: "toyota",
  });
  await expect(page.getByText(/^Clase/)).toHaveCount(0);
  await expect(page.getByText("Taxi", { exact: true })).toHaveCount(0);
});

test("back to «Nuevo vehículo» after saving is another send too, never the first one's answer (F2-K2)", async ({
  page,
}) => {
  const t = await team("atrasnuevo");
  const ana = await customer(t, "Ana Ñ Atrás");
  await signIn(page, t.reception.email);
  await page.goto(`/app/clientes/${ana}`);
  await page.getByRole("link", { name: "Agregar vehículo" }).click();
  const add = async () => {
    await expect(
      page.getByRole("heading", { level: 1, name: "Nuevo vehículo" }),
    ).toBeVisible();
    await plate(page).fill("BÑZ-303");
    await pickType(page, "Pickup");
    await save(page);
    await expect(page).toHaveURL(VEHICLE);
    return idOf(page);
  };
  const first = await add();
  // Its page in first: one still opening as Back is pressed comes over the form.
  await expect(
    page.getByRole("heading", { level: 1, name: "Placa BÑZ-303" }),
  ).toBeVisible();
  await written(
    t,
    "UPDATE vehicles SET plate = 'BÑZ404' WHERE id = $1 RETURNING id",
    [first],
  );
  await page.goBack();
  const second = await add();
  expect(second).not.toBe(first);
  expect((await saved(t, second)).plate).toBe("BÑZ303");
});

test("«Nuevo vehículo» opened again is another send: the plate a vehicle had, with the same details, is a vehicle of its own (F2-K)", async ({
  page,
}) => {
  const t = await team("otravez");
  const ana = await customer(t, "Ana Ñ Otra Vez");
  await signIn(page, t.reception.email);
  await page.goto(`/app/clientes/${ana}`);
  const add = async () => {
    await page.getByRole("link", { name: "Agregar vehículo" }).click();
    await expect(
      page.getByRole("heading", { level: 1, name: "Nuevo vehículo" }),
    ).toBeVisible();
    await plate(page).fill("BÑZ-101");
    await pickType(page, "Pickup");
    await save(page);
    await expect(page).toHaveURL(VEHICLE);
    return idOf(page);
  };
  const first = await add();
  await written(
    t,
    "UPDATE vehicles SET plate = 'BÑZ202' WHERE id = $1 RETURNING id",
    [first],
  );
  await page
    .getByRole("main")
    .getByRole("link", { name: /Ana Ñ Otra Vez/ })
    .first()
    .click();
  await expect(page).toHaveURL(new RegExp(`/app/clientes/${ana}$`));
  const second = await add();
  expect(second).not.toBe(first);
  expect((await saved(t, second)).plate).toBe("BÑZ101");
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
  const cedula = fisica();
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

test("without scripts: a new vehicle with make and model chosen, a repeated plate, an edit and an owner change", async ({
  page,
}) => {
  const t = await team("sin");
  const ana = await customer(t, "Ana Ñ Sin Guion");
  const luis = await customer(t, "Luis Ñ Sin Guion");
  const taken = await vehicle(t, luis, "BÑR488");
  await signIn(page, t.reception.email);
  await page.route(NO_SCRIPTS, (r) => r.abort());

  // The browser's selects: the type's makes and the make's models come with the page again (F2-H).
  await page.goto(`/app/clientes/${ana}/vehiculos/nuevo`);
  // One plain plate field, before the type: no class to choose, nothing waits.
  await expect(page.getByRole("radio")).toHaveCount(0);
  await plate(page).fill("bñr 489");
  await page.getByLabel("Tipo de vehículo").selectOption("suv");
  await page.getByRole("button", { name: "Ver marcas" }).click();
  await make(page).selectOption("Toyota");
  await page.getByRole("button", { name: "Ver modelos" }).click();
  await model(page).selectOption("Rush");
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
  await make(page).selectOption({ label: "Otra marca" });
  // What becomes of it is said once something is written, as with the scripts.
  const reviewed = page.getByText(/para sumarla a la lista/);
  await expect(reviewed).toBeHidden();
  const brand = page.getByLabel("Nombre de la marca");
  await brand.fill("Marca Ñ Rara");
  await expect(brand).toHaveAccessibleDescription(
    "Si no está en la lista, se guarda como «Otra». La revisamos para sumarla a la lista.",
  );
  await expect(reviewed).toBeVisible();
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

  // «Otra»: a make the catalog lacks is saved as written in its field.
  await plate(page).fill("ÑÑ 9");
  await page.getByLabel("Tipo de vehículo").selectOption("automobile");
  await make(page).selectOption({ label: "Otra marca" });
  await page.getByLabel("Nombre de la marca").fill("Marca Ñ Rara");
  await model(page).selectOption({ label: "Otro modelo" });
  const name = page.getByLabel("Nombre del modelo");
  await name.fill("Modelo Ñ");
  await expect(name).toHaveAccessibleDescription(
    "Si no está en la lista, se guarda como «Otro». Lo revisamos para sumarlo a la lista.",
  );
  await expect(page.getByText(/para sumarlo a la lista/)).toBeVisible();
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
  // Enter in a field saves: «Ver marcas» and «Ver modelos» come after the form's default button.
  await page.getByLabel(/^Año/).press("Enter");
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
    new RegExp(
      `/app/vehiculos/${id}/dueno\\?dueno=[0-9a-f-]{36}&de=[0-9a-f-]{36}$`,
    ),
  );
  await page.getByRole("button", { name: "Cambiar dueño" }).click();
  await expect(page).toHaveURL(`/app/vehiculos/${id}?aviso=dueno-cambiado`);
  await expect(
    page
      .getByRole("region", { name: "Dueño" })
      .getByRole("link", { name: "Luis Ñ Sin Guion" }),
  ).toBeVisible();
});

// A refusal shows what was sent, cleared values included, never the saved ones (docs/forms.md).
for (const scripts of [true, false])
  test(`«Sin placa» unchecked on an edit whose plate is then a repeat: refused at the plate, the box still unchecked, ${scripts ? "with" : "without"} scripts`, async ({
    page,
  }) => {
    const t = await team(scripts ? "libre" : "libresin");
    const ana = await customer(t, "Ana Ñ Libre");
    await vehicle(t, ana, "BÑR484");
    const id = await written(
      t,
      `INSERT INTO vehicles (shop_id, customer_id, plate, no_plate, type, make_id, model_id, year, color)
       VALUES ($1, $2, 'BÑR484', true, 'suv', 'toyota', 'toyota-rush', 2020, 'red') RETURNING id`,
      [t.shopId, ana],
    );
    await signIn(page, t.owner.email);
    if (!scripts) await page.route(NO_SCRIPTS, (r) => r.abort());
    await page.goto(`/app/vehiculos/${id}/editar`);
    const free = page.getByRole("checkbox", { name: "Sin placa / extranjera" });
    await expect(free).toBeChecked();
    await page.getByText("Sin placa / extranjera").click();
    await expect(free).not.toBeChecked();
    await page.getByRole("button", { name: "Guardar cambios" }).click();
    await expect(plate(page)).toHaveAccessibleDescription(
      /Ya existe un vehículo con esta placa/,
    );
    await expect(free).not.toBeChecked();
    await expect(plate(page)).toHaveValue(/^BÑR\W?484$/);
    expect(await saved(t, id)).toMatchObject({
      plate: "BÑR484",
      no_plate: true,
    });
  });
