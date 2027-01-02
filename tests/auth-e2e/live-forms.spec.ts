import type { Browser, BrowserContext, Page } from "@playwright/test";
import { signIn } from "../support/auth";
import {
  drafted,
  EDIT_FORMS,
  running,
  type EditForm,
} from "../support/edit-forms";
import { hears, liveFetches } from "../support/live";
import { holdPlaces } from "../support/places";
import { shopDb, type Team } from "../support/team";
import { expect, test } from "../support/test";
import { toast } from "../support/toasts";
import { mobile, plateOf, stamp } from "../support/unique";

// A live update while an edit form is open (F2-K2; docs/realtime.md, rule 6): never under who types, said, and theirs to load.
const db = shopDb();
let t: Team;
const signed: Partial<
  Record<EditForm["me"], Awaited<ReturnType<BrowserContext["storageState"]>>>
> = {};
test.beforeAll(async ({ browser }) => {
  test.setTimeout(90_000);
  t = await db.team("envivo");
  for (const me of ["admin", "reception"] as const) {
    const context = await browser.newContext();
    const page = await context.newPage();
    await signIn(page, t[me].email);
    signed[me] = await context.storageState();
    await context.close();
  }
});
test.afterAll(() => db.db.end());

let context: BrowserContext | undefined;
let page: Page;
test.afterEach(() => context?.close());

for (const f of EDIT_FORMS)
  test(`${f.name}: a change arriving under who types moves no field and is said; «Ver cambios» loads it`, async ({
    browser,
  }) => {
    context = await browser.newContext({ storageState: signed[f.me] });
    page = await context.newPage();
    const it = await f.arrange(db, t);
    await page.goto(it.href);
    await running(page);
    await hears(page, f.topic(t));
    const field = f.field(page);
    await field.fill(f.mine);
    const moved = await holdPlaces(page, f.still);
    await it.theirs();
    const notice = page.getByRole("status").filter({ hasText: f.title(t) });
    await expect(notice).toBeVisible();
    expect(await moved()).toEqual([]);
    await expect(field).toHaveValue(f.mine);
    await expect(field).toBeFocused();

    await notice.getByRole("button", { name: "Ver cambios" }).click();
    const dialog = page.getByRole("dialog", { name: f.title(t) });
    await expect(dialog).toContainText(f.row.theirs);
    await expect(dialog).toContainText(f.row.mine);
    await dialog.getByRole("button", { name: /^Usar lo de / }).click();
    await expect(dialog).toBeHidden();
    await expect(field).toHaveValue(f.theirsShown);
    await expect(notice).toHaveCount(0);
    expect(await it.now()).toMatchObject(f.saved.theirs);
  });

for (const f of EDIT_FORMS)
  test(`${f.name}: a save that had no connection, then «Usar lo de …» or «Guardar lo mío»: its message goes, nothing is left to try again (DANOS4)`, async ({
    browser,
  }) => {
    context = await browser.newContext({ storageState: signed[f.me] });
    page = await context.newPage();
    const lost = toast(page, "alert", /^No hay conexión/);
    for (const way of [/^Usar lo de /, "Guardar lo mío"]) {
      const it = await f.arrange(db, t);
      await page.goto(it.href);
      await running(page);
      await hears(page, f.topic(t));
      await f.field(page).fill(f.mine);
      await it.theirs();
      const see = page.getByRole("button", { name: "Ver cambios" });
      await expect(see).toBeVisible();
      await context.setOffline(true);
      await page.getByRole("button", { name: f.save, exact: true }).click();
      await expect(lost).toBeVisible();
      await context.setOffline(false);
      await see.click();
      await page
        .getByRole("dialog", { name: f.title(t) })
        .getByRole("button", { name: way })
        .click();
      if (way === "Guardar lo mío")
        await expect.poll(it.now).toMatchObject(f.saved.mine);
      else await expect(f.field(page)).toHaveValue(f.theirsShown);
      await expect(lost).toHaveCount(0);
    }
  });

for (const f of EDIT_FORMS)
  test(`${f.name}: a save that had no connection, then one that lands: only the good answer is said, on whatever page it opens (DANOS4)`, async ({
    browser,
  }) => {
    context = await browser.newContext({ storageState: signed[f.me] });
    page = await context.newPage();
    const lost = toast(page, "alert", /^No hay conexión/);
    const save = page.getByRole("button", { name: f.save, exact: true });
    await page.goto((await f.arrange(db, t)).href);
    await running(page);
    await f.field(page).fill(f.mine);
    await context.setOffline(true);
    await save.click();
    await expect(lost).toBeVisible();
    await context.setOffline(false);
    await save.click();
    await expect(toast(page, "status", / guardad[oa]s?\.$/)).toBeVisible();
    await expect(lost).toHaveCount(0);
  });

test("«Cambiar dueño» on step 2: what had no connection goes with the new customer's form, saved or not, and once the owner is changed (DANOS4)", async ({
  browser,
}) => {
  context = await browser.newContext({ storageState: signed.reception });
  page = await context.newPage();
  const lost = toast(page, "alert", /^No hay conexión/);
  // No connection, said once; then it is back.
  const cut = async (press: () => Promise<void>) => {
    await context!.setOffline(true);
    await press();
    await expect(lost).toBeVisible();
    await context!.setOffline(false);
  };
  const car = await db.vehicle(
    t,
    await db.customer(t, "Marta Ñ Antes"),
    plateOf("GD"),
  );
  const draft = await db.written(
    t.reception,
    "INSERT INTO receptions (shop_id, vehicle_id) VALUES ($1, $2) RETURNING id",
    [t.shopId, car],
  );
  await page.goto(`/app/recibir?recepcion=${draft}&paso=2&cambiar=1`);
  await running(page);
  const customer = page.locator("[data-new-owner]");
  const save = () =>
    customer.getByRole("button", { name: "Guardar cliente" }).click();
  const written = async (name: string) => {
    await page.getByRole("button", { name: "Cliente nuevo" }).click();
    for (const [box, value] of [
      ["Nombre completo", name],
      ["Teléfono", mobile()],
    ])
      await customer
        .getByRole("textbox", { name: box, exact: true })
        .fill(value);
  };
  await written(`Ana Ñ ${stamp()}`);
  await cut(save);
  await customer.getByRole("button", { name: "Cancelar" }).click();
  await page
    .getByRole("dialog", { name: "¿Dejar este cliente sin guardar?" })
    .getByRole("button", { name: "Dejarlo" })
    .click();
  await expect(customer).toHaveCount(0);
  await expect(lost).toHaveCount(0);

  const beto = `Beto Ñ ${stamp()}`;
  await written(beto);
  await cut(save);
  await save();
  await expect(customer).toHaveCount(0);
  await expect(page.getByRole("main")).toContainText(beto);
  await expect(lost).toHaveCount(0);

  const change = () =>
    page.getByRole("button", { name: "Cambiar dueño" }).click();
  await cut(change);
  await change();
  await expect(toast(page, "status", "Dueño cambiado.")).toBeVisible();
  await expect(lost).toHaveCount(0);
});

for (const where of ["la página del vehículo", "el paso 2"] as const)
  test(`«Cambiar dueño» in ${where}: the owner changed while choosing the new one is said, and moves nothing; the choice as it was`, async ({
    browser,
  }) => {
    context = await browser.newContext({ storageState: signed.reception });
    page = await context.newPage();
    const [marta, ana, beto] = await Promise.all(
      ["Marta Ñ Dueña", "Ana Ñ Nueva", "Beto Ñ Otro"].map((n) =>
        db.customer(t, n),
      ),
    );
    const car = await db.vehicle(t, marta, plateOf("GL"));
    const draft = await db.written(
      t.reception,
      "INSERT INTO receptions (shop_id, vehicle_id) VALUES ($1, $2) RETURNING id",
      [t.shopId, car],
    );
    await page.goto(
      where === "el paso 2"
        ? `/app/recibir?recepcion=${draft}&paso=2&cambiar=1&dueno=${ana}`
        : `/app/vehiculos/${car}/dueno?dueno=${ana}`,
    );
    await running(page);
    await expect(page.getByText("Ana Ñ Nueva")).toBeVisible();
    await hears(page, ":customers");
    const moved = await holdPlaces(page);
    await db.written(
      t.owner,
      "UPDATE vehicles SET customer_id = $2 WHERE id = $1 RETURNING id",
      [car, beto],
    );
    const notice = page
      .getByRole("status")
      .filter({ hasText: "El dueño cambió mientras usted elegía" });
    await expect(notice).toContainText("Ahora es de Beto Ñ Otro");
    expect(await moved()).toEqual([]);
    await expect(page.getByText("Ana Ñ Nueva")).toBeVisible();
    await notice.getByRole("button", { name: "Ver cambios" }).click();
    await expect(
      page.getByRole("dialog", {
        name: "El dueño cambió mientras usted elegía",
      }),
    ).toContainText("Beto Ñ Otro");
  });

test("a step someone else saved is said and moves nothing: drawn again with nothing typed, over what was typed, and after a reload (F2-M)", async ({
  browser,
}) => {
  context = await browser.newContext({ storageState: signed.reception });
  page = await context.newPage();
  const car = await db.vehicle(
    t,
    await db.customer(t, "Marta Ñ Paso"),
    plateOf("GP"),
  );
  const id = await db.written(
    t.reception,
    "INSERT INTO receptions (shop_id, vehicle_id, step, reported) VALUES ($1, $2, 3, 'Ruido al frenar.') RETURNING id",
    [t.shopId, car],
  );
  const theirs = (words: string) =>
    db.written(
      t.owner,
      "UPDATE receptions SET reported = $2 WHERE id = $1 RETURNING id",
      [id, words],
    );
  await page.goto(`/app/recibir?recepcion=${id}&paso=3`);
  await running(page);
  const words = page.getByRole("textbox", { name: "Lo que dice el cliente" });
  await expect(words).toHaveValue("Ruido al frenar.");
  await hears(page, `:reception:${id}`);
  const said = (text: string) =>
    page.getByRole("status").filter({ hasText: text });
  let moved = await holdPlaces(page);
  await theirs("Ruido al girar.");
  await expect(words).toHaveValue("Ruido al girar.");
  await expect(said(`${t.owner.name} actualizó este paso.`)).toBeVisible();
  expect(await moved()).toEqual([]);

  // Typed over: what they saved meanwhile is said where the last notice stood.
  await words.fill("Ruido al frenar en bajada.");
  moved = await holdPlaces(page);
  await theirs("Ruido siempre.");
  const kept = said(`${t.owner.name} guardó este paso mientras usted escribía`);
  await expect(kept).toBeVisible();
  expect(await moved()).toEqual([]);

  // Back from a reload over a newer save: said again, and still nothing stands elsewhere.
  await drafted(page, "Ruido al frenar en bajada.");
  await page.reload();
  await running(page);
  await expect(kept).toBeVisible();
  await expect(words).toHaveValue("Ruido al frenar en bajada.");
  expect(await moved()).toEqual([]);
});

test("«Cambiar dueño», a new customer: passed on while theirs is written, seen as it happens, it is said and never overwritten unasked (F2-L)", async ({
  browser,
}) => {
  context = await browser.newContext({ storageState: signed.reception });
  page = await context.newPage();
  const [marta, ana, beto] = ["Marta", "Ana", "Beto"].map(
    (n) => `${n} Ñ ${stamp()}`,
  );
  const car = await db.vehicle(t, await db.customer(t, marta), plateOf("GV"));
  const passedTo = await db.customer(t, beto);
  await page.goto(`/app/vehiculos/${car}/dueno`);
  await running(page);
  await page.getByRole("button", { name: "Cliente nuevo" }).click();
  const customer = page.locator("[data-new-owner]");
  const box = (name: string) =>
    customer.getByRole("textbox", { name, exact: true });
  await box("Nombre completo").fill(ana);
  await hears(page, ":customers");
  await db.written(
    t.owner,
    "UPDATE vehicles SET customer_id = $2 WHERE id = $1 RETURNING id",
    [car, passedTo],
  );
  const main = page.getByRole("main");
  await expect(main).toContainText(`ahora de ${beto}`);
  await expect(box("Nombre completo")).toHaveValue(ana);
  await box("Teléfono").fill(mobile());
  await customer.getByRole("button", { name: "Guardar cliente" }).click();
  await expect(customer).toHaveCount(0);
  await expect(main).toContainText(ana);
  await expect(main).toContainText(`Ahora es de ${beto}`);
  await page.getByRole("button", { name: "Cambiar dueño" }).click();
  // The comparison covers the page as it opens.
  const both = page.getByRole("dialog", {
    name: "El dueño cambió mientras usted elegía",
  });
  await expect(both).toContainText(beto);
  await expect(both).toContainText(ana);
  const { rows } = await db.db.query(
    "SELECT customer_id FROM vehicles WHERE id = $1",
    [car],
  );
  expect(rows[0].customer_id).toBe(passedTo);
});

test("saved in place, twice in a row: a person's own save is never someone else's", async ({
  browser,
}) => {
  context = await browser.newContext({ storageState: signed.admin });
  page = await context.newPage();
  for (const [href, field, save, said] of [
    ["/app/perfil", "Nombre y apellido", "Guardar", /./],
    [
      "/app/ajustes",
      "Nombre del taller",
      "Guardar cambios",
      "Datos del taller guardados.",
    ],
  ] as const) {
    await page.goto(href);
    await running(page);
    const box = page.getByRole("textbox", { name: field, exact: true });
    for (const name of [`Uno Ñ ${mobile()}`, `Dos Ñ ${mobile()}`]) {
      await box.fill(name);
      await page.getByRole("button", { name: save, exact: true }).click();
      await expect(toast(page, "status", said)).toBeVisible();
      await expect(box).toHaveValue(name);
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(
        page.getByRole("button", { name: "Ver cambios" }),
      ).toHaveCount(0);
    }
    await page.reload();
    await expect(box).toHaveValue(/^Dos Ñ /);
  }
});

// Open, the comparison holds still (docs/realtime.md, rule 6): opened again until the fetch is in.
const comparedWith = (text: string) =>
  expect(async () => {
    await page.getByRole("button", { name: "Ver cambios" }).click();
    const dialog = page.getByRole("dialog");
    const said = await dialog.textContent();
    await dialog.getByRole("button", { name: "Decidir después" }).click();
    expect(said).toContain(text);
  }).toPass();

for (const name of ["Ajustes", "«Mi perfil»"])
  test(`${name}: after a save in place, every later save of someone else's is said over what is typed, and none replaces it`, async ({
    browser,
  }) => {
    const f = EDIT_FORMS.find((e) => e.name === name)!;
    context = await browser.newContext({ storageState: signed[f.me] });
    page = await context.newPage();
    const it = await f.arrange(db, t);
    await page.goto(it.href);
    await running(page);
    await hears(page, f.topic(t));
    const field = f.field(page);
    await field.fill("Guardado Ñ Antes");
    await page.getByRole("button", { name: f.save, exact: true }).click();
    await expect
      .poll(async () => (await it.now()).name)
      .toBe("Guardado Ñ Antes");
    await expect(toast(page, "status", /./)).toBeVisible();
    await field.fill(f.mine);
    await it.theirs();
    const notice = page.getByRole("status").filter({ hasText: f.title(t) });
    await expect(notice).toBeVisible();
    await expect(field).toHaveValue(f.mine);
    // Another one: said still, with the newest.
    const newest = `${f.theirsShown} dos`;
    await db.written(
      f.me === "admin" && name === "Ajustes" ? t.owner : t.admin,
      name === "Ajustes"
        ? "UPDATE shops SET name = $2 WHERE id = $1 RETURNING id"
        : "UPDATE profiles SET name = $2 WHERE id = $1 RETURNING id",
      [name === "Ajustes" ? t.shopId : t.admin.id, newest],
    );
    await comparedWith(newest);
    await expect(field).toHaveValue(f.mine);
  });

for (const name of ["Ajustes", "«Mi perfil»"])
  test(`${name}: saved in place, the focus still on the button, the next save of someone else's is drawn, the focus where it was`, async ({
    browser,
  }) => {
    const f = EDIT_FORMS.find((e) => e.name === name)!;
    context = await browser.newContext({ storageState: signed[f.me] });
    page = await context.newPage();
    const it = await f.arrange(db, t);
    await page.goto(it.href);
    await running(page);
    await hears(page, f.topic(t));
    const send = page.getByRole("button", { name: f.save, exact: true });
    await f.field(page).fill("Guardado Ñ Antes");
    await send.click();
    await expect(toast(page, "status", /./)).toBeVisible();
    await expect(send).toBeFocused();
    await it.theirs();
    await expect(f.field(page)).toHaveValue(f.theirsShown);
    await expect(send).toBeFocused();
    await expect(page.getByRole("button", { name: "Ver cambios" })).toHaveCount(
      0,
    );
  });

const notesOf = (id: string, notes: string) =>
  db.written(
    t.owner,
    "UPDATE customers SET notes = $2 WHERE id = $1 RETURNING id",
    [id, notes],
  );
async function editing(browser: Browser, notes: string) {
  context = await browser.newContext({ storageState: signed.reception });
  page = await context.newPage();
  const id = (await db.customer(t, "Marta Ñ Viva"))!;
  await page.goto(`/app/clientes/${id}/editar`);
  await running(page);
  await hears(page, ":customers");
  const field = page.getByRole("textbox", { name: /^Notas/ });
  await field.fill(notes);
  return { id, field };
}

test("the comparison open, it stays as the person reads it; closed, the newest is there", async ({
  browser,
}) => {
  const { id, field } = await editing(browser, "Lo mío");
  await notesOf(id, "Primera");
  const see = page.getByRole("button", { name: "Ver cambios" });
  await see.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Primera");
  const fetched = liveFetches(page);
  await notesOf(id, "Segunda");
  // Time for a live fetch to have come and gone, were it not held.
  await page.waitForTimeout(3000);
  expect(fetched()).toBe(0);
  await expect(dialog).toContainText("Primera");
  await dialog.getByRole("button", { name: "Decidir después" }).click();
  await expect.poll(fetched).toBeGreaterThan(0);
  await comparedWith("Segunda");
  await expect(field).toHaveValue("Lo mío");
});

test("both wrote the same: nothing to choose, so nothing is said, and leaving asks nothing", async ({
  browser,
}) => {
  const { id, field } = await editing(browser, "Lo mismo");
  const fetched = liveFetches(page);
  await notesOf(id, "Lo mismo");
  await expect.poll(fetched).toBeGreaterThan(0);
  await expect(field).toHaveValue("Lo mismo");
  await page.getByRole("link", { name: "Cancelar" }).click();
  await expect(page).toHaveURL(new RegExp(`/app/clientes/${id}$`));
});

test("a second save while the comparison is open: «Usar lo de…» ends with the newest in the field", async ({
  browser,
}) => {
  const { id, field } = await editing(browser, "Lo mío");
  await notesOf(id, "Primera");
  await page.getByRole("button", { name: "Ver cambios" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Primera");
  await notesOf(id, "Segunda");
  await dialog.getByRole("button", { name: /^Usar lo de / }).click();
  await expect(field).toHaveValue("Segunda");
});

test("the cursor in a field, nothing typed: «Guardar cambios» pressed over someone else's save is sent and compared, never swapped in silence (F2-L)", async ({
  browser,
}) => {
  const f = EDIT_FORMS.find((e) => e.name === "«Editar cliente»")!;
  context = await browser.newContext({ storageState: signed[f.me] });
  page = await context.newPage();
  const it = await f.arrange(db, t);
  await page.goto(it.href);
  await running(page);
  await hears(page, f.topic(t));
  await f.field(page).focus();
  const fetched = liveFetches(page);
  await it.theirs();
  await expect.poll(fetched).toBeGreaterThan(0);
  await page.waitForLoadState("networkidle");
  const send = page.getByRole("button", { name: f.save, exact: true });
  // A finger's press, longer than any timer of the page's.
  await send.click({ delay: 120 });
  const dialog = page.getByRole("dialog", { name: f.title(t) });
  await expect(dialog).toContainText(f.row.theirs);
  await dialog.getByRole("button", { name: /^Usar lo de / }).click();
  await expect(f.field(page)).toHaveValue(f.theirsShown);
});
