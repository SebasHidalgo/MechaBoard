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

test("an unknown plate: its new owner and its vehicle, without leaving the flow", async ({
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
  await fresh.getByRole("link", { name: "Agregarlo" }).click();

  await expect(page).toHaveURL(/\/app\/recibir\/nuevo\?placa=CL248133$/);
  await expect(heading(page, "¿De quién es CL-248133?")).toBeVisible();
  await page.getByRole("searchbox", { name: "Buscar al dueño" }).fill("rosa");
  await expect(page.getByText("Nadie con «rosa».")).toBeVisible();
  await shots(page, "recibir-de-quien");
  await page.getByRole("link", { name: "Cliente nuevo" }).click();

  await expect(page).toHaveURL(
    /\/app\/recibir\/nuevo\/cliente\?placa=CL248133/,
  );
  await expect(heading(page, "El dueño de CL-248133")).toBeVisible();
  // The search's words start the form.
  await expect(
    page.getByRole("textbox", { name: "Nombre completo", exact: true }),
  ).toHaveValue("rosa");
  await page
    .getByRole("textbox", { name: "Nombre completo", exact: true })
    .fill("Rosa Ñ Nueva");
  await page
    .getByRole("textbox", { name: "Teléfono", exact: true })
    .fill(shown(mobile()));
  await page.getByRole("button", { name: "Guardar y seguir" }).click();

  // The vehicle: the plate comes typed, its class read, the types it suggests first (F2-F, point 6).
  await expect(page).toHaveURL(
    /\/app\/recibir\/nuevo\/vehiculo\?placa=CL248133&cliente=/,
  );
  await expect(toast(page, "status", "Cliente agregado.")).toBeVisible();
  await expect(heading(page, "Nuevo vehículo: CL-248133")).toBeVisible();
  const plate = page.getByRole("textbox", { name: "Placa", exact: true });
  await expect(plate).toHaveValue("CL-248133");
  await expect(page.locator("#plate-class")).toHaveText("Clase: Carga liviana");
  await page
    .getByRole("combobox", { name: "Tipo de vehículo" })
    .and(page.locator(":not(select)"))
    .click();
  const list = page.getByRole("listbox", { name: "Tipo de vehículo" });
  const suggested = list.getByRole("group", { name: "Según la placa" });
  await expect(suggested.getByRole("option")).toHaveText([
    "Pickup",
    /^Panel o furgoneta/,
    /^Camión liviano/,
  ]);
  await suggested.getByRole("option", { name: "Pickup" }).click();
  await shots(page, "recibir-vehiculo");
  await page.getByRole("button", { name: "Guardar y seguir" }).click();

  // Saved together with its draft: the reception goes on at step 2.
  await expect(page).toHaveURL(STEP("cliente"));
  await expect(page.getByRole("region", { name: "Dueño" })).toContainText(
    "Rosa Ñ Nueva",
  );
  const { rows } = await db.query(
    `SELECT v.plate, v.type, c.name FROM receptions r JOIN vehicles v ON v.id = r.vehicle_id
     JOIN customers c ON c.id = r.customer_id WHERE r.shop_id = $1 AND r.status = 'draft'`,
    [t.shopId],
  );
  expect(rows).toEqual([
    { plate: "CL248133", type: "pickup", name: "Rosa Ñ Nueva" },
  ]);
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
    "/app/recibir/nuevo?placa=BÑT999",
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

test("a save from a page left behind is refused; the owner changed from step 2; a draft discarded", async ({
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

  // Two tabs on step 3: the second save meets the first's, and is refused, never overwriting it.
  const other = await page.context().newPage();
  await other.goto(page.url());
  const words = (p: Page) =>
    p.getByRole("textbox", { name: "Lo que dice el cliente" });
  await words(page).fill("Primero.");
  await next(page);
  await expect(page).toHaveURL(STEP("kilometraje"));
  await words(other).fill("Segundo.");
  await next(other);
  await expect(
    toast(
      other,
      "alert",
      "Alguien más guardó esta recepción mientras usted la tenía abierta. Revise cómo quedó y guarde de nuevo.",
    ),
  ).toBeVisible();
  expect((await draftOf(car)).reported).toBe("Primero.");
  // Drawn again with the saved revision: what was typed stays, and saving it again goes through.
  await expect(words(other)).toHaveValue("Segundo.");
  await next(other);
  await expect(other).toHaveURL(STEP("kilometraje"));
  expect((await draftOf(car)).reported).toBe("Segundo.");
  await other.close();

  // «Cambiar dueño» from step 2, and back to it.
  await page.goto(page.url().replace(/kilometraje$/, "cliente"));
  await page.getByRole("link", { name: "Cambiar dueño" }).click();
  await expect(page).toHaveURL(
    /\/app\/vehiculos\/[0-9a-f-]{36}\/dueno\?volver=/,
  );
  await page
    .getByRole("searchbox", { name: "Buscar al nuevo dueño" })
    .fill("luis");
  await page.getByText("Luis Ñ Después").click();
  await page.getByRole("button", { name: "Cambiar dueño" }).click();
  await expect(page).toHaveURL(STEP("cliente"));
  await expect(toast(page, "status", "Dueño cambiado.")).toBeVisible();
  await expect(page.getByRole("region", { name: "Dueño" })).toContainText(
    "Luis Ñ Después",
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
