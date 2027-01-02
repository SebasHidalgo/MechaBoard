import { randomBytes } from "node:crypto";
import type { Locator, Page } from "@playwright/test";
import pg from "pg";
import { createAccount, named, signIn } from "../support/auth";
import { shopWithOwner } from "../support/shops";
import { shots } from "../support/shots";
import { expect, test } from "../support/test";
import { choose, sent, skin } from "../support/select";
import { toast } from "../support/toasts";
import { fisica, landline, mobile, plateOf, stamp } from "../support/unique";

// The form standard (docs/forms.md, F2-D2): shaped as typed, limits, hints, a phone's line, errors that go, live checks, what is kept.
const NO_SCRIPTS = "**/_next/static/chunks/**/*.js";
const db = new pg.Pool({ connectionString: process.env.DIRECT_URL });
test.afterAll(() => db.end());

type Person = { email: string; id: string };
async function person(tag: string, name: string): Promise<Person> {
  const email = `std-${tag}+${stamp()}@mechaboard.test`;
  await createAccount(email);
  await named(email, name);
  const { rows } = await db.query<{ id: string }>(
    "SELECT id FROM auth.users WHERE email = lower($1)",
    [email],
  );
  return { email, id: rows[0].id };
}

async function team(label: string) {
  const owner = await person(`${label}-d`, `Dueña ${label}`);
  const reception = await person(`${label}-r`, `Recepción ${label}`);
  const { id: shopId } = await shopWithOwner(owner.id, {
    name: `Taller Ñ ${label}`,
    canton: "103",
    phone: "2222-3333",
  });
  await db.query(
    "INSERT INTO memberships (shop_id, profile_id, role) VALUES ($1, $2, 'reception')",
    [shopId, reception.id],
  );
  return { shopId, owner, reception };
}

// As the database's owner writes it, by the shop's owner; the guard sets the line from the phone.
async function customer(
  t: Awaited<ReturnType<typeof team>>,
  c: { name: string; phone: string; idNumber?: string },
) {
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT set_config('app.profile_id', $1, true)", [
      t.owner.id,
    ]);
    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO customers (shop_id, kind, name, phone, id_type, id_number)
       VALUES ($1, 'person', $2, $3, $4::id_type, $5) RETURNING id`,
      [
        t.shopId,
        c.name,
        c.phone,
        c.idNumber ? "cedula_fisica" : null,
        c.idNumber ?? null,
      ],
    );
    await client.query("COMMIT");
    return rows[0].id;
  } catch (e) {
    await client.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

const field = (page: Page, label: string | RegExp) =>
  page.getByRole("textbox", { name: label, exact: typeof label === "string" });
const caret = (input: Locator) =>
  input.evaluate((el: HTMLInputElement) => el.selectionStart);
const putCaret = (input: Locator, at: number) =>
  input.evaluate((el: HTMLInputElement, n) => el.setSelectionRange(n, n), at);
// A paste as the browser sends it, so a test can paste what no keyboard types.
const paste = (input: Locator, text: string) =>
  input.evaluate((el, t) => {
    const data = new DataTransfer();
    data.setData("text/plain", t);
    el.dispatchEvent(
      new ClipboardEvent("paste", {
        clipboardData: data,
        bubbles: true,
        cancelable: true,
      }),
    );
  }, text);
const drafts = (page: Page) =>
  page.evaluate(() =>
    Object.keys(sessionStorage).filter((k) =>
      k.startsWith("mechaboard:borrador:"),
    ),
  );
// The bottom bar's on a phone, the rail's on a wide screen.
const nav = (page: Page, name: string) =>
  page
    .getByRole("navigation", { name: "Secciones" })
    .getByRole("link", { name, exact: true })
    .filter({ visible: true });

test("a phone and an identification take their shape as typed: caret, a hyphen deleted across, a pasted +506, the limit", async ({
  page,
}) => {
  const t = await team("forma");
  await signIn(page, t.reception.email);
  await page.goto("/app/clientes/nuevo");
  const phone = field(page, "Teléfono");
  await expect(phone).toHaveAttribute("inputmode", "tel");

  await phone.pressSequentially("88123456");
  await expect(phone).toHaveValue("8812-3456");
  // A 9th digit typed does nothing.
  await phone.press("7");
  await expect(phone).toHaveValue("8812-3456");
  // Backspace right after the hyphen takes the digit before it; the caret stays among the digits.
  await putCaret(phone, 5);
  await phone.press("Backspace");
  await expect(phone).toHaveValue("8813-456");
  expect(await caret(phone)).toBe(3);
  await phone.press("2");
  await expect(phone).toHaveValue("8812-3456");
  expect(await caret(phone)).toBe(4);
  // Undo and redo walk the field's own steps, not the shaping.
  await phone.press("ControlOrMeta+z");
  await expect(phone).toHaveValue("8813-456");
  await phone.press("ControlOrMeta+z");
  await expect(phone).toHaveValue("8812-3456");
  await phone.press("ControlOrMeta+Shift+z");
  await expect(phone).toHaveValue("8813-456");
  await phone.press("ControlOrMeta+y");
  await expect(phone).toHaveValue("8812-3456");

  // Pasted with the country code, in either of its written forms: it still fits.
  for (const pasted of ["+506 8812 3456", "(506) 8812-3456"]) {
    await phone.fill(pasted);
    await expect(phone).toHaveValue("8812-3456");
  }
  // Too long even without the code: kept whole, said at the field.
  await phone.fill("8812345678");
  await expect(phone).toHaveValue("8812-345678");
  await expect(phone).toHaveAccessibleDescription(
    /Tiene 10 dígitos: un teléfono de Costa Rica tiene 8\./,
  );
  await phone.press("End");
  await phone.press("Backspace");
  await phone.press("Backspace");
  await expect(phone).toHaveValue("8812-3456");
  await expect(phone).not.toHaveAccessibleDescription(/Tiene/);
  // Another country's, with + and its code: grouped, not Costa Rica's mask.
  await phone.fill("+12125550123");
  await expect(phone).toHaveValue("+1 212 555 0123");

  // The identification's hint is only the chosen type's.
  const number = field(page, "Número");
  const fisicaHint = page.getByText("9 dígitos", { exact: true });
  await expect(number).toBeDisabled();
  await expect(number).toHaveAttribute("placeholder", "Primero elija el tipo");
  await expect(fisicaHint).toBeHidden();
  await choose(page, "Tipo", "Cédula física");
  await expect(fisicaHint).toBeVisible();
  await expect(number).toBeFocused();
  await expect(number).toHaveAttribute("placeholder", "Ej.: 1-0234-0567");
  await expect(page.getByText("De 3 a 20 letras y números")).toBeHidden();
  await shots(page, "cliente-nuevo-fisica");
  await expect(number).toHaveAttribute("inputmode", "numeric");
  await number.pressSequentially("1023405670");
  await expect(number).toHaveValue("1-0234-0567");
  // A number that no longer fits the new type is cleared; one that does stays.
  await choose(page, "Tipo", "Pasaporte");
  await expect(page.getByText("De 3 a 20 letras y números")).toBeVisible();
  await expect(fisicaHint).toBeHidden();
  await expect(number).toHaveValue("102340567");
  await choose(page, "Tipo", "DIMEX");
  await expect(number).toHaveValue("");
  await choose(page, "Tipo", "Pasaporte");
  await number.pressSequentially("ab12cd");
  await expect(number).toHaveValue("AB12CD");

  // A plain field's paste too long is refused whole, never cut: said at the field until it changes.
  const notes = page.getByRole("textbox", { name: /^Notas/ });
  await notes.fill("Pide factura.");
  await paste(notes, "ñ".repeat(495));
  await expect(notes).toHaveValue("Pide factura.");
  await expect(notes).toHaveAccessibleDescription(
    /Lo que pegó no cabe: aquí caben hasta 500 caracteres\./,
  );
  await notes.press("End");
  await notes.press("Backspace");
  await expect(notes).not.toHaveAccessibleDescription(/Lo que pegó/);

  // The lead says what is required for the kind chosen.
  const person = page.getByText(
    "Solo el nombre y el teléfono son obligatorios.",
  );
  const company = page.getByText(
    "Obligatorios: la razón social, la cédula jurídica y el teléfono.",
  );
  await expect(person).toBeVisible();
  await expect(company).toBeHidden();
  await page.getByText("Empresa", { exact: true }).click();
  await expect(company).toBeVisible();
  await expect(person).toBeHidden();
  await shots(page, "cliente-nuevo-empresa");
});

test("the customer search refuses a paste too long whole, at the field, until it changes", async ({
  page,
}) => {
  const t = await team("busca");
  await signIn(page, t.reception.email);
  await page.goto("/app/clientes");
  const search = page.getByRole("searchbox", {
    name: "Buscar por placa, nombre o teléfono",
  });
  await search.fill("Ñuñez");
  await paste(search, "x".repeat(116));
  await expect(search).toHaveValue("Ñuñez");
  await expect(search).toHaveAttribute("aria-invalid", "true");
  await expect(search).toHaveAccessibleDescription(
    /Lo que pegó no cabe: aquí caben hasta 120 caracteres\./,
  );
  await search.press("End");
  await search.press("Backspace");
  await expect(search).not.toHaveAccessibleDescription(/Lo que pegó/);
  await expect(search).not.toHaveAttribute("aria-invalid", "true");
});

test("the customer search keeps what was typed before the scripts arrived, and searches it", async ({
  page,
}) => {
  const t = await team("temprano");
  await signIn(page, t.reception.email);
  let release = () => {};
  const held = new Promise<void>((r) => (release = r));
  await page.route("**/_next/static/chunks/**/*.js", async (r) => {
    await held;
    await r.continue();
  });
  await page.goto("/app/clientes", { waitUntil: "commit" });
  const search = page.getByRole("searchbox", {
    name: "Buscar por placa, nombre o teléfono",
  });
  await search.fill("nunez");
  release();
  await page.waitForFunction(() =>
    Object.keys(document.querySelector('input[name="q"]') ?? {}).some((k) =>
      k.startsWith("__reactProps"),
    ),
  );
  await expect(page).toHaveURL(/\?q=nunez$/);
  await expect(search).toHaveValue("nunez");
  await paste(search, "x".repeat(116));
  await expect(search).toHaveValue("nunez");
});

test("a filled text area keeps what was typed before the scripts arrived and while they took over: a step's report, a customer's notes of two lines (F2-J)", async ({
  page,
}) => {
  const t = await team("notas");
  const id = await customer(t, {
    name: "Begoña Notas",
    phone: `+506${mobile()}`,
  });
  const owned = async (sql: string, params: unknown[]) => {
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
  };
  await owned(
    // Kept as a form posts it, its line break CRLF: the field shows LF (F2-J).
    "UPDATE customers SET notes = E'Nota guardada.\\r\\nSegunda línea.' WHERE id = $1 RETURNING id",
    [id],
  );
  const car = await owned(
    `INSERT INTO vehicles (shop_id, customer_id, plate, type, make_id, model_id, year, color)
     VALUES ($1, $2, $3, 'suv', 'toyota', 'toyota-rush', 2020, 'red') RETURNING id`,
    [t.shopId, id, plateOf("NT")],
  );
  const draft = await owned(
    `INSERT INTO receptions (shop_id, vehicle_id, step, reported)
     VALUES ($1, $2, 2, E'Guardado antes.\\nSegunda línea.') RETURNING id`,
    [t.shopId, car],
  );
  await signIn(page, t.owner.email);
  for (const [path, box] of [
    [`/app/recibir?recepcion=${draft}&paso=3`, 'textarea[name="reported"]'],
    [`/app/clientes/${id}/editar`, 'textarea[name="notes"]'],
  ] as const) {
    let release = () => {};
    const held = new Promise<void>((r) => (release = r));
    await page.route(NO_SCRIPTS, async (r) => {
      await held;
      await r.continue();
    });
    await page.goto(path, { waitUntil: "commit" });
    const area = page.locator(box);
    await area.fill("Escrito antes de los scripts.");
    release();
    await area.pressSequentially(" Y más.", { delay: 30 });
    await page.waitForFunction(
      (sel) =>
        Object.keys(document.querySelector(sel) ?? {}).some((k) =>
          k.startsWith("__reactProps"),
        ),
      box,
    );
    await expect(area).toHaveValue("Escrito antes de los scripts. Y más.");
    // Kept as a change: leaving asks first (the reception offers to save it, F2-I3).
    await page
      .getByRole("link", { name: /^(Salir|Cancelar)$/ })
      .first()
      .click();
    await expect(page.getByRole("dialog")).toContainText(
      path.includes("recibir")
        ? "¿Guarda los cambios antes de salir?"
        : "Tiene cambios sin guardar",
    );
    await page.getByRole("button", { name: "Seguir editando" }).click();
    await expect(area).toHaveValue("Escrito antes de los scripts. Y más.");
    await page.unrouteAll({ behavior: "ignoreErrors" });
  }
});

// Each one-line field's height, and the gap under each label or a choice's legend, as the page lays them out.
const layout = (page: Page) =>
  page.locator("main form").evaluateAll((forms) =>
    forms.flatMap((form) => {
      const out: { name: string; height?: number; gap?: number }[] = [];
      for (const el of form.querySelectorAll<HTMLElement>(
        "input:not([type=hidden],[type=checkbox],[type=radio]), select",
      ))
        if (el.offsetParent)
          out.push({ name: el.id, height: el.getBoundingClientRect().height });
      for (const label of form.querySelectorAll<HTMLLabelElement>(
        "label[for]",
      )) {
        const control = label.control;
        if (!control?.offsetParent || control.tagName === "TEXTAREA") continue;
        const gap =
          control.getBoundingClientRect().top -
          label.getBoundingClientRect().bottom;
        out.push({ name: label.htmlFor, gap: Math.round(gap) });
      }
      for (const legend of form.querySelectorAll<HTMLElement>(
        "fieldset:has(input[type=radio]) > legend",
      )) {
        const next = legend.nextElementSibling;
        if (!next || !legend.offsetParent) continue;
        const gap =
          next.getBoundingClientRect().top -
          legend.getBoundingClientRect().bottom;
        out.push({ name: legend.textContent ?? "", gap: Math.round(gap) });
      }
      return out;
    }),
  );

test("every one-line field is as tall as the others, and every label sits as far from its field, at 360 and 1440", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const t = await team("alto");
  const id = await customer(t, {
    name: "Ana Ñ Alta",
    phone: `+506${mobile()}`,
  });
  await signIn(page, t.reception.email);
  for (const path of [
    "/app/clientes/nuevo",
    `/app/clientes/${id}/vehiculos/nuevo`,
  ])
    for (const width of [360, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(path);
      if (path.endsWith("/clientes/nuevo"))
        await choose(page, "Tipo", "Cédula física");
      const found = await layout(page);
      expect(
        found.filter((f) => f.height !== undefined).length,
      ).toBeGreaterThan(3);
      for (const f of found) {
        if (f.height !== undefined)
          expect(f, `${path} ${width}`).toEqual({ name: f.name, height: 52 });
        if (f.gap !== undefined)
          expect(f, `${path} ${width}`).toEqual({ name: f.name, gap: 6 });
      }
    }
});

test("a mobile offers WhatsApp and «Llamar»; a landline is «Teléfono fijo», with its own WhatsApp option; another country's offers both", async ({
  page,
}) => {
  const t = await team("linea");
  const cel = await customer(t, {
    name: "Celia Móvil",
    phone: `+506${mobile()}`,
  });
  const fijo = await customer(t, {
    name: "Fito Fijo",
    phone: `+506${landline()}`,
  });
  const fuera = await customer(t, {
    name: "Fern Abroad",
    phone: "+12125550123",
  });
  await signIn(page, t.owner.email);
  const data = page.getByRole("region", { name: "Datos" });
  const offered = async (whatsapp: boolean, term: string) => {
    await expect(data.getByText(term, { exact: true })).toBeVisible();
    await expect(data.getByRole("link", { name: "Llamar" })).toBeVisible();
    await expect(data.getByRole("link", { name: "WhatsApp" })).toHaveCount(
      whatsapp ? 1 : 0,
    );
  };

  await page.goto(`/app/clientes/${cel}`);
  await offered(true, "Teléfono");
  await page.goto(`/app/clientes/${cel}/editar`);
  await expect(page.getByLabel("Este fijo tiene WhatsApp")).toHaveCount(0);

  await page.goto(`/app/clientes/${fuera}`);
  await offered(true, "Teléfono");

  await page.goto(`/app/clientes/${fijo}`);
  await offered(false, "Teléfono fijo");
  await shots(page, "cliente-fijo");
  await page.goto(`/app/clientes/${fijo}/editar`);
  await expect(fixedTag(page)).toBeVisible();
  await expect(mark(page)).toBeVisible();
  // Under the phone, as tall as its field: at 390 and 768 alike (F2-J3).
  const size = page.viewportSize()!;
  for (const width of [360, 390, 768]) {
    await page.setViewportSize({ width, height: size.height });
    const card = await page
      .locator("label")
      .filter({ has: mark(page) })
      .boundingBox();
    const input = await field(page, "Teléfono").boundingBox();
    expect(card!.height, `${width}`).toBeCloseTo(input!.height, 0);
    expect(card!.y, `${width}`).toBeGreaterThan(input!.y + input!.height);
  }
  await page.setViewportSize(size);
  await shots(page, "cliente-fijo-editar");
  await mark(page).check();
  await page.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(toast(page, "status", "Cambios guardados.")).toBeVisible();
  await offered(true, "Teléfono fijo");
  const { rows } = await db.query(
    "SELECT phone_line, has_whatsapp FROM customers WHERE id = $1",
    [fijo],
  );
  expect(rows).toEqual([{ phone_line: "landline", has_whatsapp: true }]);
});

// «Número fijo» and «¿Este fijo tiene WhatsApp?» (F2-J3): there while the number reads as a landline, gone with it.
const fixedTag = (page: Page) => page.getByText("Número fijo", { exact: true });
const mark = (page: Page) =>
  page.getByRole("checkbox", { name: "¿Este fijo tiene WhatsApp?" });
/** The phone's field emptied and typed again, key by key. */
async function retype(phone: Locator, digits: string) {
  await phone.fill("");
  await phone.pressSequentially(digits);
}
async function landlineMark(
  page: Page,
  phone: Locator,
  start: "empty" | "landline",
) {
  if (start === "empty") {
    await expect(fixedTag(page)).toHaveCount(0);
    await expect(mark(page)).toHaveCount(0);
    // Not whole yet: nothing to say.
    await phone.pressSequentially("2222");
    await expect(mark(page)).toHaveCount(0);
    await phone.pressSequentially("1234");
  }
  await expect(fixedTag(page)).toBeVisible();
  await expect(mark(page)).toBeVisible();
  await mark(page).check();
  // A mobile: both go, and the mark with them.
  await retype(phone, mobile());
  await expect(fixedTag(page)).toHaveCount(0);
  await expect(mark(page)).toHaveCount(0);
  await retype(phone, landline());
  await expect(fixedTag(page)).toBeVisible();
  await expect(mark(page)).not.toBeChecked();
  // Emptied: gone too.
  await phone.fill("");
  await expect(mark(page)).toHaveCount(0);
}

test("«Número fijo» and its WhatsApp question come and go as the number is typed: the new customer's form, the edit's, and the shop's data; a mobile clears the mark (F2-J3)", async ({
  page,
}) => {
  const t = await team("tecleo");
  await signIn(page, t.owner.email);
  await page.goto("/app/clientes/nuevo");
  const phone = field(page, "Teléfono");
  await landlineMark(page, phone, "empty");
  // Saved a landline marked: the customer has WhatsApp.
  await field(page, "Nombre completo").fill("Fabi Ñ Fija");
  const theirs = landline();
  await phone.pressSequentially(theirs);
  await mark(page).check();
  await page.getByRole("button", { name: "Guardar cliente" }).click();
  await expect(page).toHaveURL(/\/app\/clientes\/[0-9a-f-]{36}/);
  const saved = async () =>
    (
      await db.query(
        "SELECT phone_line, has_whatsapp, landline_whatsapp FROM customers WHERE shop_id = $1 AND name = 'Fabi Ñ Fija'",
        [t.shopId],
      )
    ).rows[0];
  expect(await saved()).toEqual({
    phone_line: "landline",
    has_whatsapp: true,
    landline_whatsapp: true,
  });

  // The edit: the mark as saved, and a mobile that clears it. A full load: Next keeps «Nuevo cliente» hidden after a link, its ids too.
  const edit = `${new URL(page.url()).pathname}/editar`;
  await page.goto(edit);
  await expect(mark(page)).toBeChecked();
  await landlineMark(page, phone, "landline");
  await retype(phone, mobile());
  await page.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(toast(page, "status", "Cambios guardados.")).toBeVisible();
  expect(await saved()).toEqual({
    phone_line: "mobile",
    has_whatsapp: true,
    landline_whatsapp: false,
  });
  await page.goto(edit);
  await retype(phone, landline());
  await expect(mark(page)).not.toBeChecked();

  // The shop's data in Ajustes: its landline, then marked.
  await page.goto("/app/ajustes");
  const shopPhone = field(page, "Teléfono del taller");
  await landlineMark(page, shopPhone, "landline");
  await shopPhone.pressSequentially("22223333");
  await mark(page).check();
  await shots(page, "ajustes-fijo");
  await page.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(page.getByText("Datos del taller guardados.")).toBeVisible();
  await page.reload();
  await expect(mark(page)).toBeChecked();
  expect(
    (
      await db.query("SELECT landline_whatsapp FROM shops WHERE id = $1", [
        t.shopId,
      ])
    ).rows[0].landline_whatsapp,
  ).toBe(true);
});

test("with JavaScript off the question is always there and says it counts only for a landline; the server keeps the mark on a landline alone (F2-J3)", async ({
  page: signedIn,
  browser,
}) => {
  const t = await team("sinfijo");
  await signIn(signedIn, t.owner.email);
  // The same session with JavaScript off: <noscript> shows only there.
  const off = await browser.newContext({
    javaScriptEnabled: false,
    storageState: await signedIn.context().storageState(),
  });
  const page = await off.newPage();
  const kept = async (name: string) =>
    (
      await db.query(
        "SELECT phone_line, landline_whatsapp FROM customers WHERE shop_id = $1 AND name = $2",
        [t.shopId, name],
      )
    ).rows[0];
  for (const [name, digits, line, marked] of [
    ["Mora Ñ Móvil", mobile(), "mobile", false],
    ["Fina Ñ Fija", landline(), "landline", true],
  ] as const) {
    await page.goto("/app/clientes/nuevo");
    // Playwright's text search skips <noscript>; the line is the question's description.
    await expect(mark(page)).toHaveAccessibleDescription(
      "Solo cuenta si el teléfono es fijo: empieza con 2 o 4.",
    );
    await field(page, "Nombre completo").fill(name);
    await field(page, "Teléfono").fill(digits);
    await mark(page).check();
    await page.getByRole("button", { name: "Guardar cliente" }).click();
    await expect(page).toHaveURL(/\?aviso=cliente-agregado$/);
    expect(await kept(name)).toEqual({
      phone_line: line,
      landline_whatsapp: marked,
    });
  }
  await off.close();
});

test("a field's error goes as soon as the field changes, in the customer's form and the profile's", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const t = await team("errores");
  await signIn(page, t.reception.email);
  await page.goto("/app/clientes/nuevo");
  await field(page, "Nombre completo").fill("Errores Ñ");
  // Short of 8 digits: the server's refusal, which the browser lets through.
  const phone = field(page, "Teléfono");
  await phone.pressSequentially("8812");
  await page.getByRole("button", { name: "Guardar cliente" }).click();
  await expect(phone).toHaveAccessibleDescription(/Escriba los 8 dígitos/);
  await phone.press("3");
  await expect(phone).not.toHaveAccessibleDescription(/Escriba los 8 dígitos/);
  await expect(phone).not.toHaveAttribute("aria-invalid", "true");

  await page.goto("/app/perfil");
  const own = field(page, /^Teléfono/);
  await own.fill("1234");
  await page.getByRole("button", { name: "Guardar" }).click();
  await expect(own).toHaveAccessibleDescription(
    "Escriba los 8 dígitos de su teléfono, o déjelo vacío.",
  );
  // Still not a phone: the error goes all the same, until the next save says it again.
  await own.press("5");
  await expect(own).not.toHaveAccessibleDescription(/Escriba/);
});

test("Enter in a field sends the form and leaves the page where it was, with the problem's field on screen", async ({
  page,
}) => {
  const t = await team("intro");
  await signIn(page, t.reception.email);
  await page.setViewportSize({ width: 390, height: 640 });
  await page.goto("/app/clientes/nuevo");
  const phone = page.getByRole("textbox", { name: "Teléfono", exact: true });
  const name = page.getByRole("textbox", {
    name: "Nombre completo",
    exact: true,
  });
  await phone.fill("12");
  await name.fill("Begoña Ñ Intro");
  const at = await page.evaluate(() => window.scrollY);
  await name.press("Enter");
  await expect(phone).toHaveAttribute("aria-invalid", "true");
  await expect(phone).toBeInViewport();
  expect(await page.evaluate(() => window.scrollY)).toBe(at);
});

test("a phone or an identification already in the shop is found while typing, before saving", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const t = await team("vivo");
  const taken = mobile();
  const cedula = fisica();
  const id = await customer(t, {
    name: "Begoña Ya Está",
    phone: `+506${taken}`,
    idNumber: cedula,
  });
  await signIn(page, t.reception.email);
  await page.goto("/app/clientes/nuevo");
  const phone = field(page, "Teléfono");
  await phone.pressSequentially(taken);
  await expect(phone).toHaveAccessibleDescription(
    /Ya existe un cliente con este teléfono: Begoña Ya Está\./,
  );
  await expect(
    page.getByRole("link", { name: "Usar ese cliente" }),
  ).toHaveAttribute("href", `/app/clientes/${id}`);
  await shots(page, "cliente-repetido-en-vivo");
  await phone.press("Backspace");
  await expect(
    page.getByRole("link", { name: "Usar ese cliente" }),
  ).toHaveCount(0);

  await choose(page, "Tipo", "Cédula física");
  const number = field(page, "Número");
  await number.pressSequentially(cedula);
  await expect(number).toHaveAccessibleDescription(
    /Ya existe un cliente con esta identificación: Begoña Ya Está\./,
  );
  const { rows } = await db.query(
    "SELECT count(*)::int AS n FROM customers WHERE shop_id = $1",
    [t.shopId],
  );
  expect(rows[0].n).toBe(1);
});

test("reception's identification checks stop at the limit: on the screen, and with the screen skipped", async ({
  page,
}) => {
  const t = await team("limite");
  // The hour's 30 already used, as the database counts them.
  for (let i = 0; i < 30; i++)
    await db.query(
      "INSERT INTO customer_id_checks (shop_id, profile_id, id_hash) VALUES ($1, $2, $3)",
      [t.shopId, t.reception.id, randomBytes(32).toString("hex")],
    );
  const LIMIT =
    /Llegó al límite de identificaciones que puede revisar por ahora\./;
  await signIn(page, t.reception.email);
  await page.goto("/app/clientes/nuevo");
  await choose(page, "Tipo", "Cédula física");
  const number = field(page, "Número");
  await number.pressSequentially(fisica());
  await expect(number).toHaveAccessibleDescription(LIMIT);

  // No live check before the scripts: the save itself is refused, at the field.
  await page.route(NO_SCRIPTS, (r) => r.abort());
  await page.goto("/app/clientes/nuevo");
  await field(page, "Nombre completo").fill("Sin Límite Ñ");
  await field(page, "Teléfono").fill(mobile());
  await page.getByLabel("Tipo").selectOption("cedula_fisica");
  await field(page, "Número").fill(fisica());
  await page.getByRole("button", { name: "Guardar cliente" }).click();
  await expect(page).toHaveURL(/\/app\/clientes\/nuevo\?respuesta=[\w-]+$/);
  await expect(field(page, "Número")).toHaveAccessibleDescription(LIMIT);
  const { rows } = await db.query(
    "SELECT count(*)::int AS n FROM customers WHERE shop_id = $1",
    [t.shopId],
  );
  expect(rows[0].n).toBe(0);
});

test("what was typed survives a reload, is gone after leaving, and leaving with changes asks first", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const t = await team("guardar");
  await signIn(page, t.reception.email);
  await page.goto("/app/clientes");
  // Nothing typed: leaving asks nothing.
  await page.getByRole("link", { name: "Agregar cliente" }).click();
  await expect(field(page, "Nombre completo")).toBeVisible();
  await nav(page, "Pizarra").click();
  await expect(page).toHaveURL(/\/app$/);
  // Typed and taken back, while the identification waits for its type: nothing changed.
  await page.goto("/app/clientes/nuevo");
  await field(page, "Nombre completo").fill("Ñ");
  await field(page, "Nombre completo").fill("");
  await nav(page, "Pizarra").click();
  await expect(page).toHaveURL(/\/app$/);

  // An untouched form whose masks shaped what the page gave: nothing changed.
  const id = await customer(t, {
    name: "Ñandú Intacto",
    phone: `+506${mobile()}`,
    idNumber: fisica(),
  });
  await page.goto(`/app/clientes/${id}/editar`);
  await expect(field(page, "Teléfono")).toHaveValue(/^\d{4}-\d{4}$/);
  await nav(page, "Pizarra").click();
  await expect(page).toHaveURL(/\/app$/);

  // Typed before the scripts arrive (a slow phone): still a change, kept.
  let late = true;
  await page.route(NO_SCRIPTS, async (r) => {
    if (late) await new Promise((done) => setTimeout(done, 1500));
    await r.continue();
  });
  await page.goto("/app/clientes/nuevo", { waitUntil: "domcontentloaded" });
  await field(page, "Nombre completo").fill("Ñandú Recarga");
  late = false;
  await expect.poll(() => drafts(page), { timeout: 15_000 }).toHaveLength(1);
  await page.reload();
  await expect(field(page, "Nombre completo")).toHaveValue("Ñandú Recarga");

  await nav(page, "Clientes").click();
  const ask = page.getByRole("dialog", {
    name: "Tiene cambios sin guardar. ¿Salir sin guardar?",
  });
  await expect(ask).toBeVisible();
  await shots(page, "salir-sin-guardar");
  await ask.getByRole("button", { name: "Seguir editando" }).click();
  await expect(ask).toBeHidden();
  await expect(page).toHaveURL(/\/app\/clientes\/nuevo$/);
  await expect(field(page, "Nombre completo")).toHaveValue("Ñandú Recarga");

  await nav(page, "Clientes").click();
  await ask.getByRole("button", { name: "Salir" }).click();
  await expect(page).toHaveURL(/\/app\/clientes$/);
  expect(await drafts(page)).toEqual([]);
  // Back by a link: the form starts empty.
  await page.getByRole("link", { name: "Agregar cliente" }).click();
  await expect(field(page, "Nombre completo")).toHaveValue("");
});

test("a province and its canton, chosen, come back after a reload", async ({
  page,
}) => {
  const t = await team("canton");
  await signIn(page, t.owner.email);
  await page.goto("/app/ajustes");
  await choose(page, "Provincia", "Cartago");
  await choose(page, "Cantón", "Paraíso");
  await expect
    .poll(() =>
      page.evaluate(() =>
        Object.entries(sessionStorage).some(
          ([k, v]) => k.startsWith("mechaboard:borrador:") && v.includes("302"),
        ),
      ),
    )
    .toBe(true);
  await page.reload();
  await expect(skin(page, "Cantón")).toHaveValue("Paraíso");
  await expect(sent(page, "province")).toHaveValue("3");
  await expect(sent(page, "canton")).toHaveValue("302");
});

test("before the scripts, a refusal that is no field's shows as its toast: a page left open on another shop", async ({
  page,
  baseURL,
}) => {
  const owner = await person("dos", "Dueña Dos Talleres");
  const a = await shopWithOwner(owner.id, {
    name: "Taller Ñ Uno",
    canton: "103",
    phone: "2222-3333",
  });
  // The second shop after signing in, so sign-in goes straight to the first.
  await signIn(page, owner.email);
  const b = await shopWithOwner(owner.id, {
    name: "Taller Ñ Dos",
    canton: "103",
    phone: "2222-4444",
  });
  const shopCookie = (id: string) =>
    page
      .context()
      .addCookies([{ name: "mechaboard_shop", value: id, url: baseURL! }]);
  await shopCookie(a.id);
  await page.route(NO_SCRIPTS, (r) => r.abort());
  await page.goto("/app/ajustes");
  await expect(field(page, "Nombre del taller")).toHaveValue("Taller Ñ Uno");
  // Another tab opens the other shop meanwhile.
  await shopCookie(b.id);
  await field(page, "Nombre del taller").fill("Taller Ñ Cambiado");
  await page.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(page).toHaveURL(/\/app\/ajustes\?respuesta=[\w-]+$/);
  await expect(
    toast(
      page,
      "alert",
      "Esta página es de otro taller. Vuelva a cargarla.",
      "warning",
    ),
  ).toBeVisible();
  const { rows } = await db.query(
    "SELECT name FROM shops WHERE id = ANY($1) ORDER BY name",
    [[a.id, b.id]],
  );
  expect(rows).toEqual([{ name: "Taller Ñ Dos" }, { name: "Taller Ñ Uno" }]);

  // A field's refusal comes back at its field, with what was sent.
  await page.goto("/app/perfil");
  await field(page, /^Teléfono/).fill("1234");
  await page.getByRole("button", { name: "Guardar" }).click();
  await expect(page).toHaveURL(/\/app\/perfil\?respuesta=[\w-]+$/);
  await expect(field(page, /^Teléfono/)).toHaveAccessibleDescription(
    "Escriba los 8 dígitos de su teléfono, o déjelo vacío.",
  );
  await expect(field(page, /^Teléfono/)).toHaveValue("1234");
  await expect(page.getByText(/No se guardó: corrija lo marcado/)).toHaveCount(
    0,
  );
});
