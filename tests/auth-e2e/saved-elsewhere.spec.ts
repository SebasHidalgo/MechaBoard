import type { Browser, BrowserContext, Page } from "@playwright/test";
import { signIn } from "../support/auth";
import {
  drafted,
  EDIT_FORMS,
  running,
  type EditForm,
} from "../support/edit-forms";
import { withoutLive } from "../support/live";
import { holdPlaces } from "../support/places";
import { shopDb, type Team } from "../support/team";
import { expect, test } from "../support/test";
import { choose } from "../support/select";
import { fisica, juridica, mobile, plateOf, stamp } from "../support/unique";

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
for (const f of EDIT_FORMS)
  test(`${f.name}: reloaded with a draft typed over an older save, it is said, moving nothing, and its save is refused; never theirs overwritten in silence`, async ({
    browser,
  }) => {
    const page = await as(browser, f.me);
    const it = await f.arrange(db, t);
    await page.goto(it.href);
    await running(page);
    await f.field(page).fill(f.mine);
    await drafted(page, f.mine);
    // The same draft back from a reload, before anyone else saved: where everything stands with nothing to say.
    await page.reload();
    await running(page);
    await expect(f.field(page)).toHaveValue(f.mine);
    const moved = await holdPlaces(page, f.still);
    await it.theirs();
    await page.reload();
    await running(page);
    await expect(f.field(page)).toHaveValue(f.mine);
    await expect(
      page.getByRole("status").filter({ hasText: f.title(t) }),
    ).toBeVisible();
    expect(await moved()).toEqual([]);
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

test("a reload with a draft that says what someone else saved meanwhile: nothing to choose, nothing said, and leaving asks nothing", async ({
  browser,
}) => {
  const f = formOf("«Editar cliente»");
  const page = await as(browser, f.me);
  const it = await f.arrange(db, t);
  await page.goto(it.href);
  await running(page);
  await f.field(page).fill(f.row.theirs);
  await page.getByLabel(/^Correo/).fill("marta@example.com");
  await drafted(page, "marta@example.com");
  await it.theirs();
  await page.reload();
  await running(page);
  await expect(f.field(page)).toHaveValue(f.row.theirs);
  // Only that theirs is what is here: a notice would be drawn by now.
  await expect(
    page.getByRole("status").filter({ hasText: f.title(t) }),
  ).toHaveCount(0);
  await page.getByRole("link", { name: "Cancelar" }).click();
  await expect(page).toHaveURL(/\/app\/clientes\/[0-9a-f-]{36}$/);
});

test("without scripts, «Ver modelos» with what someone else saved meanwhile typed too: nothing to compare, nothing said", async ({
  browser,
}) => {
  const f = formOf("«Editar vehículo»");
  const page = await as(browser, f.me, false);
  const it = await f.arrange(db, t);
  await page.goto(it.href);
  await db.written(
    t.owner,
    "UPDATE vehicles SET year = 2018 WHERE id = $1 RETURNING id",
    [it.href.split("/")[3]],
  );
  await f.field(page).fill("2018");
  await page.getByRole("button", { name: "Ver modelos" }).click();
  await expect(page).toHaveURL(/recarga=/);
  await expect(f.field(page)).toHaveValue("2018");
  await expect(page.getByText(f.title(t))).toHaveCount(0);
});

test("saved with nothing typed over a page someone saved since: said, never swapped in silence, and theirs is one tap away", async ({
  browser,
}) => {
  const f = formOf("«Editar cliente»");
  const page = await as(browser, f.me);
  const it = await f.arrange(db, t);
  await page.goto(it.href);
  await running(page);
  await it.theirs();
  await f.field(page).focus();
  await save(page, f).click();
  const dialog = page.getByRole("dialog", { name: f.title(t) });
  await expect(pair(page, f.row.label)).toContainText(f.row.theirs);
  await dialog.getByRole("button", { name: "Decidir después" }).click();
  await expect(save(page, f)).toBeFocused();
  await page.getByRole("button", { name: "Ver cambios" }).click();
  await expect(
    dialog.getByRole("button", { name: "Guardar lo mío" }),
  ).toHaveCount(0);
  await dialog.getByRole("button", { name: /^Usar lo de / }).click();
  await expect(f.field(page)).toHaveValue(f.theirsShown);
  await expect(save(page, f)).toBeFocused();
});

// A company's page, its contact typed over, and someone else making it a person, which has none.
async function madeAPerson(page: Page, scripts: boolean) {
  const id = await db.customer(t, "Fletes Ñ S. A.");
  const company = juridica();
  const saves = (set: string, ...more: string[]) =>
    db.written(
      t.owner,
      `UPDATE customers SET ${set} WHERE id = $1 RETURNING id`,
      [id, ...more],
    );
  await saves(
    "kind = 'company', id_type = 'cedula_juridica', id_number = $2, contact_name = 'Luis Ñ'",
    company,
  );
  await page.goto(`/app/clientes/${id}/editar`);
  if (scripts) await running(page);
  await saves(
    "kind = 'person', id_type = NULL, id_number = NULL, contact_name = NULL",
  );
  const contact = page
    .getByRole("group", { name: /^Persona de contacto/ })
    .getByLabel("Nombre");
  await contact.fill("Ana Ñ Contacto");
  const send = page.getByRole("button", { name: "Guardar cambios" });
  await send.click();
  await expect(pair(page, "Es")).toContainText("Persona");
  await expect(pair(page, "Es")).toContainText("Empresa");
  await expect(pair(page, "Persona de contacto")).toContainText(
    "Ana Ñ Contacto",
  );
  const now = async () => {
    const { rows } = await db.db.query(
      "SELECT kind, contact_name, id_number FROM customers WHERE id = $1",
      [id],
    );
    return rows[0];
  };
  return { company, contact, send, now };
}
for (const scripts of [true, false])
  test(`a company's contact typed while someone else makes it a person, ${scripts ? "with" : "without"} scripts: the company goes with it, said, and nothing is lost`, async ({
    browser,
  }) => {
    const page = await as(browser, "admin", scripts);
    const it = await madeAPerson(page, scripts);
    if (scripts)
      await page.getByRole("button", { name: "Guardar lo mío" }).click();
    else {
      await expect(it.contact).toHaveValue("Ana Ñ Contacto");
      await it.send.click();
    }
    await expect.poll(it.now).toEqual({
      kind: "company",
      contact_name: "Ana Ñ Contacto",
      id_number: it.company,
    });
  });

test("the same by reception, who never saw the company's cédula: said as gone, and asked at its field, the contact still there", async ({
  browser,
}) => {
  const page = await as(browser, "reception");
  const it = await madeAPerson(page, true);
  await expect(pair(page, "Identificación")).toContainText("Nada");
  await page.getByRole("button", { name: "Guardar lo mío" }).click();
  await expect(page.getByLabel(/^Cédula jurídica/)).toHaveAttribute(
    "aria-invalid",
    "true",
  );
  await expect(it.contact).toHaveValue("Ana Ñ Contacto");
  expect((await it.now()).kind).toBe("person");
});

test("the conflict closed, the focus is back where the save was sent from: the button tapped, or the field with Enter", async ({
  browser,
}) => {
  const f = formOf("«Editar cliente»");
  const page = await as(browser, f.me);
  const name = page.getByLabel("Nombre completo");
  for (const [send, from] of [
    [() => save(page, f).click(), save(page, f)],
    [() => name.press("Enter"), name],
  ] as const) {
    const it = await f.arrange(db, t);
    await page.goto(it.href);
    await running(page);
    await it.theirs();
    await f.field(page).fill(f.mine);
    await send();
    const dialog = page.getByRole("dialog", { name: f.title(t) });
    await dialog.getByRole("button", { name: "Decidir después" }).click();
    await expect(dialog).toBeHidden();
    await expect(from).toBeFocused();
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
  // The draft back first: it is written over what the field holds.
  await expect(f.field(page)).toHaveValue(f.mine);
  await f.field(page).fill("31/02/2027");
  await page.getByRole("button", { name: "Ver cambios" }).click();
  await expect(pair(page, "Fecha estimada")).toContainText("31/02/2027");
  await page.getByRole("button", { name: "Guardar lo mío" }).click();
  await expect(f.field(page)).toHaveValue("31/02/2027");
  await expect(f.field(page)).toHaveAttribute("aria-invalid", "true");
  expect(await it.now()).toMatchObject(f.saved.theirs);
});

test("«Cambiar fecha estimada» is written in once its own fields took the browser's place, however late React draws them", async ({
  browser,
}) => {
  const f = formOf("«Cambiar fecha estimada»");
  const page = await as(browser, f.me);
  // React hands its work to a message port: from the form's props on, each hand-over a second late.
  await page.addInitScript(() => {
    const post = MessagePort.prototype.postMessage;
    MessagePort.prototype.postMessage = function (...args: [unknown]) {
      const form = document.querySelector("main form:not([role=search])");
      if (form && Object.keys(form).some((k) => k.startsWith("__reactProps")))
        setTimeout(() => post.apply(this, args), 1_000);
      else post.apply(this, args);
    };
  });
  await page.goto((await f.arrange(db, t)).href);
  await running(page);
  expect(await f.field(page).getAttribute("type")).toBe("text");
});

for (const [name, next] of [
  ["Fecha", "la fecha"],
  ["Hora", "la hora"],
] as const)
  test(`the browser's own «${name}», focused before the scripts arrive: the focus goes on to the field that takes its place, and ${next} picked in it stays`, async ({
    browser,
  }) => {
    const f = formOf("«Cambiar fecha estimada»");
    const page = await as(browser, f.me);
    let release = () => {};
    const held = new Promise<void>((r) => (release = r));
    await page.route("**/_next/static/chunks/**/*.js", async (r) => {
      await held;
      await r.continue().catch(() => {});
    });
    await page.goto((await f.arrange(db, t)).href, { waitUntil: "commit" });
    const field = page
      .getByLabel(name, { exact: true })
      .and(page.locator("input"));
    await expect(field).toHaveAttribute(
      "type",
      name === "Fecha" ? "date" : "time",
    );
    await field.fill(name === "Fecha" ? f.mineBefore! : "16:30");
    await field.focus();
    release();
    await expect(field).toHaveAttribute("type", "text");
    await expect(field).toHaveValue(name === "Fecha" ? f.mine : "4:30 p. m.");
    await expect(field).toBeFocused();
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

// The choice made on the page, so its address says over whose owner it was.
for (const where of ["la página del vehículo", "el paso 2"] as const)
  for (const scripts of [true, false])
    test(`«Cambiar dueño» in ${where}, ${scripts ? "with" : "without"} scripts: reloaded after someone else passed it on, the old choice is said and never goes over theirs unasked`, async ({
      browser,
    }) => {
      const page = await as(browser, "reception", scripts);
      const [marta, ana, beto] = ["Marta", "Ana", "Beto"].map(
        (n) => `${n} Ñ ${stamp()}`,
      );
      const [owner, chosen, passedTo] = await Promise.all(
        [marta, ana, beto].map((n) => db.customer(t, n)),
      );
      const car = await db.vehicle(t, owner, plateOf("GR"));
      const draft = await db.written(
        t.reception,
        "INSERT INTO receptions (shop_id, vehicle_id) VALUES ($1, $2) RETURNING id",
        [t.shopId, car],
      );
      await page.goto(
        where === "el paso 2"
          ? `/app/recibir?recepcion=${draft}&paso=2&cambiar=1`
          : `/app/vehiculos/${car}/dueno`,
      );
      if (scripts) await running(page);
      await page.getByLabel("Buscar al nuevo dueño").fill(ana);
      await page.getByRole("button", { name: "Buscar" }).click();
      await page
        .getByRole(scripts ? "button" : "link", { name: new RegExp(ana) })
        .click();
      await expect(page).toHaveURL(new RegExp(`dueno=${chosen}&de=${owner}$`));
      await db.written(
        t.owner,
        "UPDATE vehicles SET customer_id = $2 WHERE id = $1 RETURNING id",
        [car, passedTo],
      );
      await page.reload();
      const main = page.getByRole("main");
      await expect(main).toContainText(`Ahora es de ${beto}`);
      const change = page.getByRole("button", { name: "Cambiar dueño" });
      await change.click();
      if (scripts) {
        await expect(pair(page, "Dueño")).toContainText(beto);
        await expect(pair(page, "Dueño")).toContainText(ana);
      } else {
        await expect(page).toHaveURL(/respuesta=/);
        await expect(main).toContainText(`Ahora es de ${beto}`);
      }
      expect(await ownerOf(car)).toBe(passedTo);
      await (
        scripts ? page.getByRole("button", { name: "Guardar lo mío" }) : change
      ).click();
      await expect.poll(() => ownerOf(car)).toBe(chosen);
    });

// The new customer is written over the owner the page showed as it opened, whatever arrives meanwhile; a live update's is in live-forms.spec.
for (const how of ["a reload", "a refusal without scripts"] as const)
  test(`«Cambiar dueño», a new customer: passed on while theirs is written, seen by ${how}, it is said and never overwritten unasked (F2-L)`, async ({
    browser,
  }) => {
    const scripts = how === "a reload";
    const page = await as(browser, "reception", scripts);
    const [marta, ana, beto] = ["Marta", "Ana", "Beto"].map(
      (n) => `${n} Ñ ${stamp()}`,
    );
    const owner = await db.customer(t, marta);
    const passedTo = await db.customer(t, beto);
    const car = await db.vehicle(t, owner, plateOf("GN"));
    await page.goto(`/app/vehiculos/${car}/dueno`);
    if (scripts) await running(page);
    await page
      .getByRole(scripts ? "button" : "link", { name: "Cliente nuevo" })
      .click();
    const customer = page.locator("[data-new-owner]");
    const name = customer.getByRole("textbox", {
      name: "Nombre completo",
      exact: true,
    });
    await name.fill(ana);
    if (scripts) await drafted(page, ana);
    await db.written(
      t.owner,
      "UPDATE vehicles SET customer_id = $2 WHERE id = $1 RETURNING id",
      [car, passedTo],
    );
    const main = page.getByRole("main");
    const phone = customer.getByRole("textbox", {
      name: "Teléfono",
      exact: true,
    });
    const send = customer.getByRole("button", { name: "Guardar cliente" });
    if (scripts) await page.reload();
    else {
      // Too short: refused, the form comes back.
      await phone.fill("2222");
      await send.click();
    }
    await expect(main).toContainText(`ahora de ${beto}`);
    await expect(name).toHaveValue(ana);
    if (scripts) await running(page);
    await phone.fill(mobile());
    await send.click();
    await expect(customer).toHaveCount(0);
    await expect(main).toContainText(ana);
    if (scripts) await expect(main).toContainText(`Ahora es de ${beto}`);
    await page.getByRole("button", { name: "Cambiar dueño" }).click();
    // The comparison covers the page as it opens.
    if (scripts) {
      await expect(pair(page, "Dueño")).toContainText(beto);
      await expect(pair(page, "Dueño")).toContainText(ana);
    } else {
      await expect(page).toHaveURL(/respuesta=/);
      await expect(main).toContainText(`Ahora es de ${beto}`);
    }
    expect(await ownerOf(car)).toBe(passedTo);
  });
