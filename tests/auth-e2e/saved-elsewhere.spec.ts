import type { Browser, BrowserContext, Page } from "@playwright/test";
import { signIn } from "../support/auth";
import { arranged, stepUrl } from "../support/damages";
import { EDIT_FORMS, running, type EditForm } from "../support/edit-forms";
import { withoutLive } from "../support/live";
import { shopDb, type Team } from "../support/team";
import { expect, test } from "../support/test";
import { choose } from "../support/select";
import { fisica, plateOf } from "../support/unique";

// Someone else's save of the same form (F2-K2; docs/forms.md): refused, compared, and never lost. With Realtime out, so the server's refusal is what answers.
const db = shopDb();
let t: Team;
const signed: Partial<
  Record<EditForm["me"], Awaited<ReturnType<BrowserContext["storageState"]>>>
> = {};
test.beforeAll(async ({ browser }) => {
  test.setTimeout(90_000);
  t = await db.team("mismo");
  for (const me of ["admin", "reception"] as const) {
    const context = await browser.newContext();
    const page = await context.newPage();
    await signIn(page, t[me].email);
    signed[me] = await context.storageState();
    await context.close();
  }
});
test.afterAll(() => db.db.end());

const opened: BrowserContext[] = [];
test.afterEach(async () => {
  await Promise.all(opened.splice(0).map((c) => c.close()));
});
async function as(browser: Browser, me: EditForm["me"], scripts = true) {
  const context = await browser.newContext({
    storageState: signed[me],
    javaScriptEnabled: scripts,
  });
  opened.push(context);
  const page = await context.newPage();
  if (scripts) await withoutLive(page);
  return page;
}
const pair = (page: Page, label: string) =>
  page.locator("dl > div").filter({
    has: page.locator("dt", { hasText: new RegExp(`^${label}$`) }),
  });
async function compared(page: Page, f: EditForm) {
  const row = pair(page, f.row.label);
  await expect(row).toContainText(f.row.theirs);
  await expect(row).toContainText(f.row.mine);
  if (f.also)
    await expect(pair(page, f.also.label)).toContainText(f.also.value);
}

for (const f of EDIT_FORMS) {
  test(`${f.name}: a save over someone else's is refused and compared; «Guardar lo mío» keeps both, «Usar lo de…» loads theirs`, async ({
    browser,
  }) => {
    const page = await as(browser, f.me);
    const stale = async () => {
      const it = await f.arrange(db, t);
      await page.goto(it.href);
      await running(page);
      await it.theirs();
      await f.field(page).fill(f.mine);
      await page.getByRole("button", { name: f.save, exact: true }).click();
      const dialog = page.getByRole("dialog", { name: f.title(t) });
      await expect(dialog).toBeVisible();
      // The refusal is said there, once: no toast with it.
      await expect(page.locator("[data-toaster] [data-variant]")).toHaveCount(
        0,
      );
      expect(await it.now()).toMatchObject(f.saved.theirs);
      return { it, dialog };
    };
    const first = await stale();
    await compared(page, f);
    await first.dialog.getByRole("button", { name: "Guardar lo mío" }).click();
    await expect.poll(first.it.now).toMatchObject(f.saved.mine);
    await expect(first.dialog).toBeHidden();

    const second = await stale();
    // Decided later: the form still holds what was typed, and the notice opens the same choice.
    await second.dialog
      .getByRole("button", { name: "Decidir después" })
      .click();
    await expect(f.field(page)).toHaveValue(f.mine);
    await page.getByRole("button", { name: "Ver cambios" }).click();
    await second.dialog.getByRole("button", { name: /^Usar lo de / }).click();
    await expect(second.dialog).toBeHidden();
    await expect(f.field(page)).toHaveValue(f.theirsShown);
    await expect(page.getByRole("button", { name: "Ver cambios" })).toHaveCount(
      0,
    );
    expect(await second.it.now()).toMatchObject(f.saved.theirs);
  });

  test(`${f.name}, without scripts: refused, its page compares the two and keeps what was typed; saved again, it goes over theirs`, async ({
    browser,
  }) => {
    const page = await as(browser, f.me, false);
    const it = await f.arrange(db, t);
    await page.goto(it.href);
    await it.theirs();
    await f.field(page).fill(f.mineBefore ?? f.mine);
    await page.getByRole("button", { name: f.save, exact: true }).click();
    await expect(
      page.getByRole("status").filter({ hasText: f.title(t) }),
    ).toBeVisible();
    await compared(page, f);
    expect(await it.now()).toMatchObject(f.saved.theirs);
    await expect(f.field(page)).toHaveValue(f.mineBefore ?? f.mine);
    await page.getByRole("button", { name: f.save, exact: true }).click();
    await expect.poll(it.now).toMatchObject(f.saved.mine);
  });
}

const formOf = (name: string) => EDIT_FORMS.find((f) => f.name === name)!;
const save = (page: Page, f: EditForm) =>
  page.getByRole("button", { name: f.save, exact: true });
// A draft is written a moment after the last change (docs/forms.md, "What's kept when you leave").
const drafted = (page: Page, text: string) =>
  expect
    .poll(() =>
      page.evaluate(() =>
        Object.entries(sessionStorage)
          .filter(([k]) => k.startsWith("mechaboard:borrador:"))
          .map(([, v]) => v)
          .join(),
      ),
    )
    .toContain(text);

for (const f of EDIT_FORMS)
  test(`${f.name}: reloaded with a draft typed over an older save, it is said and its save is refused; never theirs overwritten in silence`, async ({
    browser,
  }) => {
    const page = await as(browser, f.me);
    const it = await f.arrange(db, t);
    await page.goto(it.href);
    await running(page);
    await f.field(page).fill(f.mine);
    await drafted(page, f.mine);
    await it.theirs();
    await page.reload();
    await running(page);
    await expect(f.field(page)).toHaveValue(f.mine);
    await expect(
      page.getByRole("status").filter({ hasText: f.title(t) }),
    ).toBeVisible();
    await save(page, f).click();
    const dialog = page.getByRole("dialog", { name: f.title(t) });
    await compared(page, f);
    expect(await it.now()).toMatchObject(f.saved.theirs);
    // Decided later and reloaded again: still over the older save.
    await dialog.getByRole("button", { name: "Decidir después" }).click();
    await page.reload();
    await running(page);
    await expect(f.field(page)).toHaveValue(f.mine);
    await page.getByRole("button", { name: "Ver cambios" }).click();
    await compared(page, f);
    await dialog.getByRole("button", { name: "Guardar lo mío" }).click();
    await expect.poll(it.now).toMatchObject(f.saved.mine);
  });

test("a reception's step, reloaded with a draft typed over an older save: said, refused, and compared", async ({
  browser,
}) => {
  const { draft } = arranged(db.db);
  const d = await draft({ ...t, mechanic: t.admin });
  const theirs = () =>
    db.written(
      t.owner,
      "UPDATE receptions SET reported = 'Lo de ella' WHERE id = $1 RETURNING id",
      [d.id],
    );
  const page = await as(browser, "reception");
  await page.goto(stepUrl(d.id, 3));
  await running(page);
  const words = page.getByRole("textbox", { name: "Lo que dice el cliente" });
  await words.fill("Lo mío");
  await drafted(page, "Lo mío");
  await theirs();
  await page.reload();
  await running(page);
  await expect(words).toHaveValue("Lo mío");
  const title = `${t.owner.name} guardó este paso mientras usted escribía`;
  await expect(
    page.getByRole("status").filter({ hasText: title }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Seguir", exact: true }).click();
  await expect(page.getByRole("dialog", { name: title })).toContainText(
    "Lo de ella",
  );
  const { rows } = await db.db.query(
    "SELECT reported FROM receptions WHERE id = $1",
    [d.id],
  );
  expect(rows[0].reported).toBe("Lo de ella");
});

test("a reception's step, without scripts: refused for its own field on a page someone saved since, the next save is compared, never over theirs", async ({
  browser,
}) => {
  const { draft } = arranged(db.db);
  const d = await draft({ ...t, mechanic: t.admin });
  const page = await as(browser, "reception", false);
  await page.goto(stepUrl(d.id, 3));
  await db.written(
    t.owner,
    "UPDATE receptions SET reported = 'Lo de ella' WHERE id = $1 RETURNING id",
    [d.id],
  );
  const words = page.getByRole("textbox", { name: "Lo que dice el cliente" });
  await words.fill(" ");
  await page.getByRole("button", { name: "Seguir", exact: true }).click();
  await expect(page.getByText("Anote qué reporta el cliente")).not.toHaveCount(
    0,
  );
  await expect(
    page.getByRole("status").filter({
      hasText: `${t.owner.name} guardó este paso mientras usted escribía`,
    }),
  ).toBeVisible();
  // Its button needs the scripts.
  await expect(page.getByRole("button", { name: "Ver cambios" })).toHaveCount(
    0,
  );
  await words.fill("Lo mío");
  await page.getByRole("button", { name: "Seguir", exact: true }).click();
  await expect(page).toHaveURL(/conflicto=1/);
  await expect(page.getByRole("main")).toContainText("Lo de ella");
  await expect(page.getByRole("main")).toContainText("Lo mío");
});

test("without scripts, a field refused on a page someone saved since: both versions are said, and theirs stays", async ({
  browser,
}) => {
  const f = formOf("«Editar cliente»");
  const page = await as(browser, f.me, false);
  const it = await f.arrange(db, t);
  await page.goto(it.href);
  await it.theirs();
  await f.field(page).fill(f.mine);
  const phone = page.getByLabel("Teléfono", { exact: true });
  const was = await phone.inputValue();
  await phone.fill("12");
  await save(page, f).click();
  await expect(phone).toHaveAttribute("aria-invalid", "true");
  await expect(phone).toHaveValue("12");
  await compared(page, f);
  await expect(page.getByLabel(/^Correo/)).toHaveValue("marta@example.com");
  await phone.fill(was);
  await save(page, f).click();
  await expect.poll(it.now).toMatchObject(f.saved.mine);
});

for (const [name, button] of [
  ["«Editar vehículo»", "Ver modelos"],
  ["Ajustes", "Ver cantones"],
] as const)
  test(`${name}, without scripts: «${button}» on a page someone saved since says both versions, and theirs stays`, async ({
    browser,
  }) => {
    const f = formOf(name);
    const page = await as(browser, f.me, false);
    const it = await f.arrange(db, t);
    await page.goto(it.href);
    await it.theirs();
    await f.field(page).fill(f.mine);
    await page.getByRole("button", { name: button }).click();
    await expect(f.field(page)).toHaveValue(f.mine);
    await compared(page, f);
    await save(page, f).click();
    await expect.poll(it.now).toMatchObject(f.saved.mine);
  });

test("«Ver modelos» without scripts, the make changed by someone else meanwhile: the form has theirs, with its models", async ({
  browser,
}) => {
  const f = formOf("«Editar vehículo»");
  const page = await as(browser, f.me, false);
  const it = await f.arrange(db, t);
  await page.goto(it.href);
  await db.written(
    t.owner,
    "UPDATE vehicles SET make_id = 'honda', model_id = 'honda-cr-v' WHERE id = $1 RETURNING id",
    [it.href.split("/")[3]],
  );
  await f.field(page).fill(f.mine);
  await page.getByRole("button", { name: "Ver modelos" }).click();
  await expect(page.getByLabel("Marca", { exact: false }).first()).toHaveValue(
    "Honda",
  );
  const model = page.locator("select[name=model]");
  await expect(model).toHaveValue("CR-V");
  await expect(model.locator("option", { hasText: "Pilot" })).not.toHaveCount(
    0,
  );
});

for (const name of ["Ajustes", "«Mi perfil»"])
  test(`${name}: saved again after «Guardar lo mío», the fields hold the newest`, async ({
    browser,
  }) => {
    const f = formOf(name);
    const page = await as(browser, f.me);
    const it = await f.arrange(db, t);
    await page.goto(it.href);
    await running(page);
    await it.theirs();
    await f.field(page).fill(f.mine);
    await save(page, f).click();
    await page.getByRole("button", { name: "Guardar lo mío" }).click();
    await expect.poll(it.now).toMatchObject(f.saved.mine);
    // Kept on the button that saves, all along.
    await expect(save(page, f)).toBeFocused();
    const newer = `${f.mine} otra vez`;
    await f.field(page).fill(newer);
    await save(page, f).click();
    await expect.poll(async () => (await it.now()).name).toBe(newer);
    await expect(save(page, f)).toHaveText(f.save);
    await expect(f.field(page)).toHaveValue(newer);
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

test("the conflict closed, the focus is back on the button that saves, sent by a tap or by Enter", async ({
  browser,
}) => {
  const f = formOf("«Editar cliente»");
  const page = await as(browser, f.me);
  for (const send of [
    () => save(page, f).click(),
    () => page.getByLabel("Nombre completo").press("Enter"),
  ]) {
    const it = await f.arrange(db, t);
    await page.goto(it.href);
    await running(page);
    await it.theirs();
    await f.field(page).fill(f.mine);
    await send();
    const dialog = page.getByRole("dialog", { name: f.title(t) });
    await dialog.getByRole("button", { name: "Decidir después" }).click();
    await expect(dialog).toBeHidden();
    await expect(save(page, f)).toBeFocused();
  }
});

for (const scripts of [true, false])
  test(`an identification both added, ${scripts ? "with" : "without"} scripts: reception's own is the one «Guardar lo mío» saves`, async ({
    browser,
  }) => {
    const page = await as(browser, "reception", scripts);
    const id = await db.customer(t, "Marta Ñ Cédula");
    const [theirs, mine] = [fisica(), fisica()];
    await page.goto(`/app/clientes/${id}/editar`);
    if (scripts) await running(page);
    await db.written(
      t.owner,
      "UPDATE customers SET id_type = 'cedula_fisica', id_number = $2 WHERE id = $1 RETURNING id",
      [id, theirs],
    );
    if (scripts) await choose(page, "Tipo", "Cédula física");
    else await page.getByLabel("Tipo").selectOption("cedula_fisica");
    const number = page.getByLabel("Número", { exact: true });
    await number.fill(mine);
    const send = page.getByRole("button", { name: "Guardar cambios" });
    await send.click();
    await expect(pair(page, "Identificación")).toContainText(theirs.slice(-4));
    if (scripts)
      await page.getByRole("button", { name: "Guardar lo mío" }).click();
    else {
      await expect(number).toBeVisible();
      await send.click();
    }
    await expect
      .poll(async () => {
        const { rows } = await db.db.query(
          "SELECT id_number FROM customers WHERE id = $1",
          [id],
        );
        return rows[0].id_number;
      })
      .toBe(mine);
  });

test("a date typed that can't be read, over someone else's: the first tap on «Ver cambios» opens it, and «Guardar lo mío» keeps the words", async ({
  browser,
}) => {
  const f = formOf("«Cambiar fecha estimada»");
  const page = await as(browser, f.me);
  const it = await f.arrange(db, t);
  await page.goto(it.href);
  await running(page);
  await f.field(page).fill(f.mine);
  await drafted(page, f.mine);
  await it.theirs();
  await page.reload();
  await running(page);
  await f.field(page).fill("31/02/2027");
  await page.getByRole("button", { name: "Ver cambios" }).click();
  await expect(pair(page, "Fecha estimada")).toContainText("31/02/2027");
  await page.getByRole("button", { name: "Guardar lo mío" }).click();
  await expect(f.field(page)).toHaveValue("31/02/2027");
  await expect(f.field(page)).toHaveAttribute("aria-invalid", "true");
  expect(await it.now()).toMatchObject(f.saved.theirs);
});

const ownerOf = (id: string) =>
  db.db
    .query("SELECT customer_id FROM vehicles WHERE id = $1", [id])
    .then((r) => r.rows[0].customer_id as string);
async function passed() {
  const [marta, ana, beto] = await Promise.all(
    ["Marta Ñ Dueña", "Ana Ñ Nueva", "Beto Ñ Otro"].map((n) =>
      db.customer(t, n),
    ),
  );
  const car = await db.vehicle(t, marta, plateOf("GD"));
  return {
    car,
    ana,
    beto,
    href: `/app/vehiculos/${car}/dueno?dueno=${ana}`,
    // The other person passes it to Beto.
    theirs: () =>
      db.written(
        t.owner,
        "UPDATE vehicles SET customer_id = $2 WHERE id = $1 RETURNING id",
        [car, beto],
      ),
  };
}

test("«Cambiar dueño»: an owner changed by someone else meanwhile is said, and changing it again takes a second yes", async ({
  browser,
}) => {
  const page = await as(browser, "reception");
  const it = await passed();
  await page.goto(it.href);
  await running(page);
  await it.theirs();
  const change = page.getByRole("button", { name: "Cambiar dueño" });
  await change.click();
  const dialog = page.getByRole("dialog", {
    name: "El dueño cambió mientras usted elegía",
  });
  await expect(pair(page, "Dueño")).toContainText("Beto Ñ Otro");
  await expect(pair(page, "Dueño")).toContainText("Ana Ñ Nueva");
  expect(await ownerOf(it.car)).toBe(it.beto);
  await dialog.getByRole("button", { name: "Guardar lo mío" }).click();
  await expect.poll(() => ownerOf(it.car)).toBe(it.ana);

  const again = await passed();
  await page.goto(again.href);
  await running(page);
  await again.theirs();
  await change.click();
  await dialog
    .getByRole("button", { name: "Usar lo de la otra persona" })
    .click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("main")).toContainText("ahora de Beto Ñ Otro");
  await expect(page.getByLabel("Buscar al nuevo dueño")).toBeFocused();
  expect(await ownerOf(again.car)).toBe(again.beto);
});

test("«Cambiar dueño», without scripts: refused, the page says whose it is now and keeps the choice; sent again, it changes", async ({
  browser,
}) => {
  const page = await as(browser, "reception", false);
  const it = await passed();
  await page.goto(it.href);
  await it.theirs();
  const change = page.getByRole("button", { name: "Cambiar dueño" });
  await change.click();
  await expect(
    page.getByText("El dueño cambió mientras usted elegía"),
  ).toBeVisible();
  await expect(page.getByRole("main")).toContainText("Ahora es de Beto Ñ Otro");
  expect(await ownerOf(it.car)).toBe(it.beto);
  await change.click();
  await expect.poll(() => ownerOf(it.car)).toBe(it.ana);
});
