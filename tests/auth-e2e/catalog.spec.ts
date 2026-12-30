import type { Locator, Page } from "@playwright/test";
import pg from "pg";
import { createAccount, named, signIn } from "../support/auth";
import { shopWithOwner } from "../support/shops";
import { expect, test } from "../support/test";
import { shots } from "../support/shots";
import { withoutLive } from "../support/live";
import { toast } from "../support/toasts";
import { mobile, serial, stamp } from "../support/unique";

// The catalog by type (F2-G3; docs/f2.md, "The catalog"): Tipo → Marca → Modelo, the shop's makes first, a type change, a vehicle off its type, the cache, small answers, no scripts.
const NO_SCRIPTS = "**/_next/static/chunks/**/*.js";
const db = new pg.Pool({ connectionString: process.env.DIRECT_URL });
test.afterAll(() => db.end());

async function shop(tag: string) {
  const email = `cat-${tag}+${stamp()}@mechaboard.test`;
  await createAccount(email);
  await named(email, `Dueña ${tag}`);
  const { rows } = await db.query<{ id: string }>(
    "SELECT id FROM auth.users WHERE email = lower($1)",
    [email],
  );
  const { id: shopId } = await shopWithOwner(rows[0].id, {
    name: `Taller Ñ ${tag}`,
    canton: "103",
    phone: "2222-3333",
  });
  return { email, ownerId: rows[0].id, shopId };
}
type Shop = Awaited<ReturnType<typeof shop>>;

// As the database's owner, by the shop's owner (the trail's actor).
async function written(s: Shop, sql: string, params: unknown[]) {
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT set_config('app.profile_id', $1, true)", [
      s.ownerId,
    ]);
    const { rows } = await client.query<{ id: string }>(sql, params);
    await client.query("COMMIT");
    return rows[0]?.id;
  } catch (e) {
    await client.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}
const customer = (s: Shop, name: string) =>
  written(
    s,
    `INSERT INTO customers (shop_id, kind, name, phone)
     VALUES ($1, 'person', $2, $3) RETURNING id`,
    [s.shopId, name, `+506${mobile()}`],
  );
const vehicle = (
  s: Shop,
  owner: string,
  type: string,
  make: string,
  model: string,
) =>
  written(
    s,
    `INSERT INTO vehicles (shop_id, customer_id, plate, type, make_id, model_id, year)
     VALUES ($1, $2, $3, $4, $5, $6, 2018) RETURNING id`,
    [s.shopId, owner, `ÑC${serial()}`, type, make, model],
  );
// A vehicle saved before its make or model left its type: written past the guard, as a catalog load keeps one (tools/db/catalog-loader.mjs).
async function offType(id: string, type: string) {
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    await client.query(
      "ALTER TABLE vehicles DISABLE TRIGGER vehicles_guard, DISABLE TRIGGER vehicles_log",
    );
    await client.query("UPDATE vehicles SET type = $2 WHERE id = $1", [
      id,
      type,
    ]);
    await client.query(
      "ALTER TABLE vehicles ENABLE TRIGGER vehicles_guard, ENABLE TRIGGER vehicles_log",
    );
    await client.query("COMMIT");
  } catch (e) {
    await client.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}
const saved = (id: string) =>
  db
    .query(
      "SELECT type, make_id, make_other, model_id, model_other, year FROM vehicles WHERE id = $1",
      [id],
    )
    .then((r) => r.rows[0]);

const make = (page: Page) => page.getByRole("combobox", { name: /^Marca/ });
const model = (page: Page) => page.getByRole("combobox", { name: /^Modelo/ });
const kindOf = (page: Page) =>
  page.getByRole("combobox", { name: "Tipo de vehículo" });
const option = (page: Page, name: string) =>
  page.getByRole("option", { name, exact: true });
// A type from the whole list, «Más tipos» opened when it is one of them; its note is part of its name.
async function pickType(page: Page, name: string) {
  await kindOf(page).and(page.locator(":not(select)")).click();
  const list = page.getByRole("listbox", { name: "Tipo de vehículo" });
  const found = list.getByRole("option", { name: new RegExp(`^${name}`) });
  if (!(await found.isVisible()))
    await list.getByRole("option", { name: "Más tipos" }).click();
  await found.click();
}
async function pickMake(page: Page, name: string) {
  await make(page).fill(name.slice(0, 3));
  await option(page, name).click();
  await expect(make(page)).toHaveValue(name);
}
const save = (page: Page, name = "Guardar vehículo") =>
  page.getByRole("button", { name }).click();

test("each type offers its own makes and models, the shop's most used first: no BMW for a pickup, the Hiace a panel and a microbús", async ({
  page,
}) => {
  const s = await shop("tipos");
  const ana = await customer(s, "Ana Ñ Tipos");
  await vehicle(s, ana, "pickup", "nissan", "nissan-frontier");
  await vehicle(s, ana, "pickup", "nissan", "nissan-frontier");
  await vehicle(s, ana, "pickup", "toyota", "toyota-hilux");
  await vehicle(s, ana, "automobile", "hyundai", "hyundai-grand-i10");
  await signIn(page, s.email);
  const fresh = `/app/clientes/${ana}/vehiculos/nuevo`;

  await page.goto(fresh);
  await pickType(page, "Pickup");
  await make(page).click();
  const makes = page.getByRole("listbox", { name: /^Marca/ });
  await expect(
    makes
      .getByRole("group", { name: "Las más usadas en su taller" })
      .getByRole("option"),
  ).toHaveText(["Nissan", "Toyota"]);
  await shots(page, "catalogo-marcas");
  const rest = makes.getByRole("group", { name: "Todas, por nombre" });
  await expect(
    rest.getByRole("option", { name: "Mitsubishi", exact: true }),
  ).toHaveCount(1);
  await expect(
    rest.getByRole("option", { name: "Hyundai", exact: true }),
  ).toHaveCount(1);
  await expect(
    makes.getByRole("option", { name: "BMW", exact: true }),
  ).toHaveCount(0);
  await make(page).fill("bmw");
  await expect(option(page, "Otra marca: «bmw»")).toBeVisible();
  await pickMake(page, "Toyota");
  await model(page).click();
  const models = page.getByRole("listbox", { name: /^Modelo/ });
  for (const name of ["Hilux", "Land Cruiser", "Tacoma"])
    await expect(models.getByRole("option", { name, exact: true })).toHaveCount(
      1,
    );
  for (const name of ["Corolla", "Rush", "Hiace"])
    await expect(models.getByRole("option", { name, exact: true })).toHaveCount(
      0,
    );

  for (const type of ["Panel o furgoneta", "Microbús"]) {
    await page.goto(fresh);
    await pickType(page, type);
    await pickMake(page, "Toyota");
    await model(page).fill("hia");
    await expect(option(page, "Hiace")).toBeVisible();
  }
});

test("a type change keeps the make and model that fit it, and clears the rest saying so", async ({
  page,
}) => {
  const s = await shop("cambio");
  const ana = await customer(s, "Ana Ñ Cambio");
  await signIn(page, s.email);
  await page.goto(`/app/clientes/${ana}/vehiculos/nuevo`);

  // The Land Cruiser is an SUV and a pickup: both stay.
  await pickType(page, "Pickup");
  await pickMake(page, "Toyota");
  await model(page).fill("land cruiser");
  await option(page, "Land Cruiser").click();
  await pickType(page, "SUV o todoterreno");
  // The SUVs' list is in once the Prado (an SUV, no pickup) is offered.
  await model(page).click();
  await expect(option(page, "Land Cruiser Prado")).toBeVisible();
  await expect(model(page)).toHaveValue("Land Cruiser");
  await expect(make(page)).toHaveValue("Toyota");
  await expect(toast(page, "status", /Se quit/)).toHaveCount(0);

  // The Rush is no pickup: it goes, Toyota stays.
  await model(page).fill("rus");
  await option(page, "Rush").click();
  await pickType(page, "Pickup");
  await expect(
    toast(
      page,
      "status",
      "Se quitó el modelo: «Rush» no es de tipo «Pickup».",
      "info",
    ),
  ).toBeVisible();
  await expect(model(page)).toHaveValue("");
  await expect(make(page)).toHaveValue("Toyota");

  // Toyota makes no motorcycle: both go.
  await model(page).fill("hilu");
  await option(page, "Hilux").click();
  await pickType(page, "Motocicleta");
  await expect(
    toast(
      page,
      "status",
      "Se quitaron la marca y el modelo: «Toyota» no tiene modelos de tipo «Motocicleta».",
      "info",
    ),
  ).toBeVisible();
  await expect(make(page)).toHaveValue("");
  await shots(page, "catalogo-cambio");

  // A make the catalog lacks («Otra») stays, whatever the type; a catalog model of another type is «Otro».
  await make(page).fill("Ñ Marca Libre");
  await pickType(page, "Pickup");
  await expect(make(page)).toHaveValue("Ñ Marca Libre");
  await pickMake(page, "Toyota");
  await model(page).fill("Corolla");
  await option(page, "Otro modelo: «Corolla»").click();
  await page
    .getByRole("textbox", { name: "Placa", exact: true })
    .fill(`ÑC${serial()}`);
  await save(page);
  await expect(page).toHaveURL(/\/app\/vehiculos\/[0-9a-f-]{36}/);
  const id = /vehiculos\/([0-9a-f-]{36})/.exec(page.url())![1];
  expect(await saved(id)).toMatchObject({
    type: "pickup",
    make_id: "toyota",
    model_id: null,
    model_other: "Corolla",
  });
});

// DANOS3: left before its list loaded, a make kept its lowercase on screen, though it was saved as the catalog's.
test("a make and a model typed and left before their lists arrive take the lists' spelling as they do; one being typed stays as typed", async ({
  page,
}) => {
  const s = await shop("letras");
  const ana = await customer(s, "Ana Ñ Letras");
  await signIn(page, s.email);
  await page.goto(`/app/clientes/${ana}/vehiculos/nuevo`);
  // Each list waits at the door until the test lets it in.
  const waiting: (() => void)[] = [];
  await page.route("**/*", async (route) => {
    if (route.request().headers()["next-action"])
      await new Promise<void>((go) => waiting.push(go));
    await route.continue();
  });
  // The page's own live fetch may wait before a list, and goes in too; what comes after the spelling stays out.
  const arrive = (field: Locator, spelling: string) =>
    expect
      .poll(
        async () => {
          const now = await field.inputValue();
          if (now !== spelling) for (const go of waiting.splice(0)) go();
          return now;
        },
        { timeout: 15_000 },
      )
      .toBe(spelling);
  await pickType(page, "SUV o todoterreno");
  await make(page).fill("toyota");
  await page.getByRole("textbox", { name: "Placa", exact: true }).focus();
  await expect(make(page)).toHaveValue("toyota");
  await arrive(make(page), "Toyota");

  await model(page).fill("rush");
  await page.getByRole("textbox", { name: "Placa", exact: true }).focus();
  await expect(model(page)).toHaveValue("rush");
  await arrive(model(page), "Rush");
  // Still in the field: nothing changes under the person's fingers.
  await model(page).fill("corolla cross");
  await expect(model(page)).toHaveValue("corolla cross");
});

test("two type changes before the first one's lists arrive still clear what does not fit, saying so", async ({
  page,
}) => {
  const s = await shop("rapido");
  const ana = await customer(s, "Ana Ñ Rápido");
  await signIn(page, s.email);
  await page.goto(`/app/clientes/${ana}/vehiculos/nuevo`);
  await pickType(page, "Pickup");
  await pickMake(page, "Toyota");
  await model(page).fill("hilu");
  await option(page, "Hilux").click();
  // From here each list takes three seconds: the second change comes before the first one's makes.
  await page.route("**/*", async (route) => {
    if (route.request().headers()["next-action"])
      await new Promise((r) => setTimeout(r, 3000));
    await route.continue();
  });
  await pickType(page, "SUV o todoterreno");
  await pickType(page, "Motocicleta");
  await expect(
    toast(
      page,
      "status",
      "Se quitaron la marca y el modelo: «Toyota» no tiene modelos de tipo «Motocicleta».",
      "info",
    ),
  ).toBeVisible({ timeout: 15_000 });
  await expect(make(page)).toHaveValue("");
  await expect(model(page)).toHaveValue("");
});

test("a vehicle saved off its type keeps its make and model, marked, and is fixed by choosing again", async ({
  page,
}) => {
  const s = await shop("fuera");
  const ana = await customer(s, "Ana Ñ Fuera");
  const id = await vehicle(s, ana, "suv", "bmw", "bmw-x5");
  await offType(id, "pickup");
  await signIn(page, s.email);
  await page.goto(`/app/vehiculos/${id}/editar`);
  await expect(kindOf(page).and(page.locator(":not(select)"))).toHaveText(
    "Pickup",
  );
  await expect(make(page)).toHaveValue("BMW");
  await expect(model(page)).toHaveValue("X5");
  await expect(make(page)).toHaveAccessibleDescription(
    "BMW no tiene vehículos tipo «Pickup» en el catálogo. Se guarda así; puede elegir otra marca o cambiar el tipo.",
  );
  await expect(model(page)).toHaveAccessibleDescription(
    "El X5 no es tipo «Pickup» en el catálogo. Se guarda así; puede elegir otro modelo o cambiar el tipo.",
  );
  await shots(page, "catalogo-fuera");

  // Nothing changes silently: saved with the year only, the make and model are as they were.
  await page.getByRole("textbox", { name: /^Año/ }).fill("2019");
  await save(page, "Guardar cambios");
  await expect(toast(page, "status", "Cambios guardados.")).toBeVisible();
  expect(await saved(id)).toMatchObject({
    type: "pickup",
    make_id: "bmw",
    model_id: "bmw-x5",
    year: 2019,
  });

  // Its own type: the marks go, nothing is cleared.
  await page.goto(`/app/vehiculos/${id}/editar`);
  await pickType(page, "SUV o todoterreno");
  // BMW's SUVs are in once the X5 is offered: under Pickup it had none.
  await model(page).click();
  await expect(option(page, "X5")).toBeVisible();
  await expect(page.getByText(/en el catálogo\. Se guarda así/)).toHaveCount(0);
  await expect(make(page)).toHaveValue("BMW");
  await expect(model(page)).toHaveValue("X5");
  await save(page, "Guardar cambios");
  await expect(toast(page, "status", "Cambios guardados.")).toBeVisible();
  expect(await saved(id)).toMatchObject({
    type: "suv",
    make_id: "bmw",
    model_id: "bmw-x5",
  });
});

test("at 1440 px the type change's toast covers no field, label or hint (F2-H: it covered the plate's hint)", async ({
  browser,
}) => {
  const s = await shop("ancho");
  const ana = await customer(s, "Ana Ñ Ancho");
  const page = await (
    await browser.newContext({
      ...test.info().project.use,
      viewport: { width: 1440, height: 900 },
      isMobile: false,
      hasTouch: false,
    })
  ).newPage();
  try {
    await signIn(page, s.email);
    await page.goto(`/app/clientes/${ana}/vehiculos/nuevo`);
    await pickType(page, "Automóvil");
    await pickMake(page, "BMW");
    await pickType(page, "Pickup");
    const said = toast(page, "status", /Se quit/);
    await expect(said).toBeVisible();
    await said.evaluate((el) =>
      Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)),
    );
    const card = (await said.boundingBox())!;
    const under = await page
      .getByRole("main")
      .locator(
        "input:not([type=hidden]), textarea, select, [role=combobox], label, [id$='-hint'], [id$='-error']",
      )
      .evaluateAll(
        (els, c) =>
          els
            .filter((e) => e.checkVisibility())
            .map((e) => ({ e, r: e.getBoundingClientRect() }))
            .filter(
              ({ r }) =>
                r.x < c.x + c.width &&
                c.x < r.x + r.width &&
                r.y < c.y + c.height &&
                c.y < r.y + r.height,
            )
            .map(({ e }) => e.id || e.textContent?.trim() || e.tagName),
        card,
      );
    expect(under).toEqual([]);
  } finally {
    await page.context().close();
  }
});

test("the lists come from the server's cache, renewed when the catalog's version changes", async ({
  page,
}) => {
  const s = await shop("cache");
  const ana = await customer(s, "Ana Ñ Caché");
  const n = serial();
  const id = `toyota-zz-e2e-${n}`;
  const name = `Ñ Caché ${n}`;
  const { rows } = await db.query<{ version: string }>(
    "SELECT version FROM vehicle_catalog_state",
  );
  const version = rows[0].version;
  // Toyota's pickups, as the form lists them once loaded.
  const listed = async () => {
    await page.goto(`/app/clientes/${ana}/vehiculos/nuevo`);
    await pickType(page, "Pickup");
    await pickMake(page, "Toyota");
    await model(page).fill("Hil");
    await expect(option(page, "Hilux")).toBeVisible();
    await model(page).fill("Ñ Caché");
  };
  await signIn(page, s.email);
  try {
    await listed();
    await db.query(
      "INSERT INTO vehicle_models (id, make_id, name) VALUES ($1, 'toyota', $2)",
      [id, name],
    );
    await db.query(
      "INSERT INTO vehicle_model_types (model_id, type) VALUES ($1, 'pickup')",
      [id],
    );
    // Added in the database alone: the server answers from its cache, without asking it.
    await listed();
    await expect(option(page, name)).toHaveCount(0);

    // A new version, as a deploy's load writes it: each server reads it within the minute (F2-H).
    await db.query("UPDATE vehicle_catalog_state SET version = $1", [
      `${version}-e2e-${n}`,
    ]);
    await expect(async () => {
      await listed();
      await expect(option(page, name)).toBeVisible({ timeout: 2000 });
    }).toPass({ timeout: 80_000, intervals: [5000] });
  } finally {
    await db.query("DELETE FROM vehicle_models WHERE id = $1", [id]);
    await db.query("UPDATE vehicle_catalog_state SET version = $1", [version]);
  }
});

test("no answer holds the whole catalog: a type's makes and a make's models, each small", async ({
  page,
}) => {
  const s = await shop("tamano");
  const ana = await customer(s, "Ana Ñ Tamaño");
  await signIn(page, s.email);
  // This page hears nothing: one that joins late fetches itself again, a page and not a list (damages.spec.ts).
  await withoutLive(page);
  const sizes: number[] = [];
  page.on("response", async (r) => {
    if (
      r.request().method() !== "POST" ||
      !r.request().headers()["next-action"]
    )
      return;
    const body = await r.body().catch(() => null);
    if (body) sizes.push(body.length);
  });
  const url = `/app/clientes/${ana}/vehiculos/nuevo`;
  // The form itself names makes only: no model rides with it.
  const html = await (await page.goto(url))!.text();
  for (const name of ["Corolla", "Pulsar NS200", "Land Cruiser"])
    expect(html).not.toContain(name);
  for (const [type, brand] of [
    ["Automóvil", "Toyota"],
    ["SUV o todoterreno", "Toyota"],
    ["Motocicleta", "Honda"],
  ]) {
    await pickType(page, type);
    await pickMake(page, brand);
    await model(page).click();
    await expect(page.getByRole("listbox", { name: /^Modelo/ })).toBeVisible();
  }
  await expect.poll(() => sizes.length).toBeGreaterThanOrEqual(6);
  const catalog = (
    await db.query("SELECT count(*)::int AS n FROM vehicle_models")
  ).rows[0].n as number;
  expect(catalog).toBeGreaterThan(2000);
  test.info().annotations.push({
    type: "answer sizes (bytes)",
    description: sizes.join(", "),
  });
  for (const size of sizes) expect(size, sizes.join(", ")).toBeLessThan(16_000);
});

test("the scripts arriving leave the focus at the make: on its list, or in the middle of a word typed with «Otra marca»", async ({
  page,
}) => {
  const s = await shop("foco");
  const ana = await customer(s, "Ana Ñ Foco");
  await signIn(page, s.email);
  for (const typing of [false, true]) {
    let release = () => {};
    const held = new Promise<void>((r) => (release = r));
    const hold = async (r: { continue(): Promise<void> }) => (
      await held,
      await r.continue().catch(() => {})
    );
    await page.route(NO_SCRIPTS, hold);
    await page.goto(`/app/clientes/${ana}/vehiculos/nuevo`, {
      waitUntil: "commit",
    });
    await page.getByLabel("Tipo de vehículo").selectOption("automobile");
    const other = page.getByRole("textbox", { name: "Nombre de la marca" });
    if (typing) {
      await make(page).selectOption({ label: "Otra marca" });
      await other.fill("Marca");
    } else await make(page).focus();
    const live = page
      .getByRole("combobox", { name: /^Marca/ })
      .and(page.locator("input"));
    await expect(live).toHaveCount(0);
    release();
    await expect(live).toBeFocused();
    await page.keyboard.type(" Ñ");
    await expect(live).toHaveValue(typing ? "Marca Ñ" : " Ñ");
    await page.unroute(NO_SCRIPTS, hold);
  }
});

test("without scripts: type, make and model are native selects, «Ver marcas» and «Ver modelos» keep what was typed, «Otra» and «Otro» have their own fields, and an edit keeps a vehicle off its type", async ({
  page,
}) => {
  const s = await shop("sin");
  const ana = await customer(s, "Ana Ñ Sin");
  const off = await vehicle(s, ana, "suv", "bmw", "bmw-x5");
  await offType(off, "pickup");
  await signIn(page, s.email);
  await page.route(NO_SCRIPTS, (r) => r.abort());
  const type = page.getByLabel("Tipo de vehículo");
  const makes = make(page);
  const models = model(page);
  const plate = page.getByRole("textbox", { name: "Placa", exact: true });
  const year = page.getByLabel(/^Año/);
  const reloaded = (button: string) =>
    page.getByRole("button", { name: button }).click();
  const back = () => expect(page).toHaveURL(/\?recarga=[\w-]{22}$/);

  await page.goto(`/app/clientes/${ana}/vehiculos/nuevo`);
  await expect(makes.locator("option")).toHaveText([
    "Elija el tipo y toque «Ver marcas»",
    "Otra marca",
  ]);
  await expect(page.getByLabel("Nombre de la marca")).toBeHidden();
  const typed = `ÑC${serial()}`;
  await plate.fill(typed);
  await year.fill("2016");
  await type.selectOption("pickup");

  // «Ver marcas»: the type's makes, everything typed kept.
  await reloaded("Ver marcas");
  await back();
  await expect(plate).toHaveValue(typed);
  await expect(year).toHaveValue("2016");
  await expect(type).toHaveValue("pickup");
  await expect(makes.locator('option[value="Toyota"]')).toHaveCount(1);
  await expect(makes.locator('option[value="BMW"]')).toHaveCount(0);
  await makes.selectOption("Toyota");

  // «Ver modelos»: the make's models of the type.
  await reloaded("Ver modelos");
  await back();
  await expect(makes).toHaveValue("Toyota");
  await expect(models.locator('option[value="Hilux"]')).toHaveCount(1);
  await expect(models.locator('option[value="Rush"]')).toHaveCount(0);
  await models.selectOption("Hilux");

  // Another type: what it lacks is cleared and said, as with the scripts.
  await type.selectOption("automobile");
  await reloaded("Ver modelos");
  await back();
  await expect(
    toast(
      page,
      "status",
      "Se quitó el modelo: «Hilux» no es de tipo «Automóvil».",
      "info",
    ),
  ).toBeVisible();
  await expect(makes).toHaveValue("Toyota");
  await expect(models).toHaveValue("");
  await expect(plate).toHaveValue(typed);

  // «Otra marca» and «Otro modelo», each with its own field, kept through a reload.
  await type.selectOption("pickup");
  await makes.selectOption({ label: "Otra marca" });
  await page.getByLabel("Nombre de la marca").fill("bmw");
  await models.selectOption({ label: "Otro modelo" });
  await page.getByLabel("Nombre del modelo").fill("x5");
  await reloaded("Ver modelos");
  await back();
  await expect(makes).toHaveValue("otra");
  await expect(page.getByLabel("Nombre de la marca")).toHaveValue("bmw");
  await expect(models).toHaveValue("otro");
  await expect(page.getByLabel("Nombre del modelo")).toHaveValue("x5");
  await save(page);
  await expect(page).toHaveURL(/\?aviso=vehiculo-agregado$/);
  const id = /vehiculos\/([0-9a-f-]{36})/.exec(page.url())![1];
  expect(await saved(id)).toMatchObject({
    type: "pickup",
    make_id: null,
    make_other: "bmw",
    model_id: null,
    model_other: "x5",
    year: 2016,
  });
  const { rows } = await db.query(
    "SELECT type FROM vehicle_catalog_misses WHERE lower(make_other) = 'bmw' AND lower(model_other) = 'x5'",
  );
  expect(rows).toContainEqual({ type: "pickup" });

  // An edit: the type's makes, and the saved one off its type, chosen and marked.
  await page.goto(`/app/vehiculos/${off}/editar`);
  await expect(makes.locator('option[value="Toyota"]')).toHaveCount(1);
  await expect(makes).toHaveValue("BMW");
  await expect(models).toHaveValue("X5");
  await expect(
    page.getByText(
      "BMW no tiene vehículos tipo «Pickup» en el catálogo. Se guarda así; puede elegir otra marca o cambiar el tipo.",
      { exact: true },
    ),
  ).toBeVisible();
  await expect(
    page.getByText(
      "El X5 no es tipo «Pickup» en el catálogo. Se guarda así; puede elegir otro modelo o cambiar el tipo.",
      { exact: true },
    ),
  ).toBeVisible();
  await year.fill("2020");
  await save(page, "Guardar cambios");
  await expect(page).toHaveURL(`/app/vehiculos/${off}?aviso=vehiculo-guardado`);
  expect(await saved(off)).toMatchObject({
    type: "pickup",
    make_id: "bmw",
    model_id: "bmw-x5",
    year: 2020,
  });
});
