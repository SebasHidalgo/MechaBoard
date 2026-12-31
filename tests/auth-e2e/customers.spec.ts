import type { Browser, BrowserContext, Page } from "@playwright/test";
import pg from "pg";
import { createAccount, named, signIn } from "../support/auth";
import { shopWithOwner } from "../support/shops";
import { expect, test } from "../support/test";
import { choose } from "../support/select";
import { shots } from "../support/shots";
import { toast } from "../support/toasts";
import {
  fisica,
  landline,
  mobile,
  plateOf,
  serial,
  stamp,
} from "../support/unique";

// The customer screens (F2-D, docs/f2.md): search, new and edit, the duplicate, each role's view, isolation, no scripts.
const NO_SCRIPTS = "**/_next/static/chunks/**/*.js";
const db = new pg.Pool({ connectionString: process.env.DIRECT_URL });
test.afterAll(() => db.end());

const shown = (d: string) => `${d.slice(0, 4)}-${d.slice(4)}`;
const fixed = () => landline();

type Person = { email: string; id: string };
async function person(tag: string, name: string): Promise<Person> {
  const email = `cli-${tag}+${stamp()}@mechaboard.test`;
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

// A customer as the database's owner writes it, by the shop's owner (the trail's actor).
async function customer(
  t: Awaited<ReturnType<typeof team>>,
  c: {
    name: string;
    phone: string;
    email?: string;
    idNumber?: string;
    idType?: "cedula_fisica" | "passport";
    notes?: string;
  },
) {
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT set_config('app.profile_id', $1, true)", [
      t.owner.id,
    ]);
    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO customers (shop_id, kind, name, phone, landline_whatsapp, id_type, id_number, notes, email)
       VALUES ($1, 'person', $2, $3, true, $4::id_type, $5, $6, $7) RETURNING id`,
      [
        t.shopId,
        c.name,
        `+506${c.phone}`,
        c.idNumber ? (c.idType ?? "cedula_fisica") : null,
        c.idNumber ?? null,
        c.notes ?? null,
        c.email ?? null,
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

// Each person in a context of their own, closed after the test, pass or fail.
const opened: BrowserContext[] = [];
test.afterEach(async () => {
  await Promise.all(opened.splice(0).map((c) => c.close()));
});
async function as(browser: Browser, who: Person) {
  const context = await browser.newContext({ ...phone });
  opened.push(context);
  const page = await context.newPage();
  await signIn(page, who.email);
  return page;
}
const phone = { viewport: { width: 390, height: 844 } };

// By the accessible name: a label's hidden half (the other kind's word) is not part of it.
const field = (page: Page, label: string | RegExp) =>
  page.getByRole("textbox", { name: label, exact: typeof label === "string" });

test("reception adds a person and a company, finds them while typing, and edits one", async ({
  page,
}) => {
  const t = await team("alta");
  await signIn(page, t.reception.email);
  await page.getByRole("link", { name: "Clientes" }).first().click();
  await expect(page).toHaveURL(/\/app\/clientes$/);
  await expect(page.getByText("Todavía no hay clientes")).toBeVisible();

  // A person, with a mobile (WhatsApp by itself) and a cédula as typed.
  const begona = mobile();
  const cedula = fisica();
  await page.getByRole("link", { name: "Agregar cliente" }).click();
  await field(page, "Nombre completo").fill("Begoña Núñez Rojas");
  await field(page, "Teléfono").fill(shown(begona));
  await choose(page, "Tipo", "Cédula física");
  await field(page, "Número").fill(
    `${cedula[0]}-${cedula.slice(1, 5)}-${cedula.slice(5)}`,
  );
  await page.getByRole("button", { name: "Guardar cliente" }).click();
  await expect(page).toHaveURL(/\/app\/clientes\/[0-9a-f-]{36}$/);
  await expect(toast(page, "status", "Cliente agregado.")).toBeVisible();
  await expect(
    page.getByRole("heading", { level: 1, name: "Begoña Núñez Rojas" }),
  ).toBeVisible();
  const data = page.getByRole("region", { name: "Datos" });
  await expect(data.getByText(shown(begona))).toBeVisible();
  await expect(data.getByRole("link", { name: "WhatsApp" })).toBeVisible();
  await expect(data.getByRole("link", { name: "Llamar" })).toBeVisible();
  // Reception sees the identification's last 4 digits only.
  await expect(data.getByText(`•••• ${cedula.slice(-4)}`)).toBeVisible();
  // The four before them, beside either neighbour: alone, the phone may hold them too.
  const [middle, last] = [cedula.slice(1, 5), cedula.slice(5)];
  const more = new RegExp(`\\b1-?${middle}|${middle}-?${last}`);
  await expect(data.getByText(more)).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Historial" })).toHaveCount(0);

  // A company: its legal name, its cédula jurídica and its contact.
  await page.goto("/app/clientes/nuevo");
  await page.getByText("Empresa", { exact: true }).click();
  await expect(field(page, "Razón social")).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Tipo" })).toBeHidden();
  await field(page, "Razón social").fill("Acarreos Ñandú del Valle S.A.");
  await field(page, "Teléfono").fill(shown(mobile()));
  await field(page, "Cédula jurídica").fill(`3-101-${serial()}`);
  await field(page, "Nombre").fill("Íñigo Muñoz");
  await page.getByRole("button", { name: "Guardar cliente" }).click();
  await expect(page).toHaveURL(/\/app\/clientes\/[0-9a-f-]{36}$/);
  await expect(
    page.getByText("Empresa", { exact: true }).filter({ visible: true }),
  ).toBeVisible();
  await expect(page.getByText("Íñigo Muñoz")).toBeVisible();

  // The search follows the typing, without a press.
  await page.goto("/app/clientes");
  // Typed until the address follows: typing before the page's scripts searches only on «Buscar».
  await expect(async () => {
    await page.getByLabel("Buscar por placa, nombre o teléfono").fill("");
    await page.getByLabel("Buscar por placa, nombre o teléfono").fill("nunez");
    await expect(page).toHaveURL(/\?q=nunez$/, { timeout: 1000 });
  }).toPass({ timeout: 20_000 });
  const results = page.getByRole("link", { name: /Begoña Núñez Rojas/ });
  await expect(results).toBeVisible();
  await expect(page.getByText("Por el nombre")).toBeVisible();
  await expect(page.getByRole("link", { name: /Acarreos/ })).toHaveCount(0);
  await page
    .getByLabel("Buscar por placa, nombre o teléfono")
    .fill(begona.slice(-4));
  await expect(page.getByText("Por el teléfono")).toBeVisible();
  // Leaving the search by the tab empties the box too.
  await page.getByRole("link", { name: "Clientes", exact: true }).click();
  await expect(page).toHaveURL(/\/app\/clientes$/);
  await expect(
    page.getByRole("heading", { name: "Todos los clientes" }),
  ).toBeVisible();
  await expect(
    page.getByLabel("Buscar por placa, nombre o teléfono"),
  ).toHaveValue("");

  // Editing keeps the identification reception never saw.
  await results.click();
  await page.getByRole("link", { name: "Editar cliente" }).click();
  await expect(
    page.getByText(`Cédula física •••• ${cedula.slice(-4)}`),
  ).toBeVisible();
  await field(page, /^Notas/).fill("Prefiere que lo llamen en la tarde.");
  await page.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(toast(page, "status", "Cambios guardados.")).toBeVisible();
  await expect(
    page.getByText("Prefiere que lo llamen en la tarde."),
  ).toBeVisible();
  const { rows } = await db.query(
    "SELECT id_number FROM customers WHERE shop_id = $1 AND name = $2",
    [t.shopId, "Begoña Núñez Rojas"],
  );
  expect(rows).toEqual([{ id_number: cedula }]);
});

test("an identification is found only on «Buscar»: a short física completed, one check for reception; a passport the owner's alone", async ({
  browser,
}) => {
  const t = await team("cedula");
  const [a, b] = [serial().slice(-3), serial().slice(-3)];
  const cedula = `10${a}0${b}`;
  const passport = plateOf("XK");
  await customer(t, {
    name: "Irene Ñ Cédula",
    phone: mobile(),
    idNumber: cedula,
  });
  await customer(t, {
    name: "Paula Ñ Pasaporte",
    phone: mobile(),
    idNumber: passport,
    idType: "passport",
  });
  const checks = async () =>
    (
      await db.query(
        "SELECT count(*)::int AS n FROM customer_id_checks WHERE shop_id = $1 AND profile_id = $2",
        [t.shopId, t.reception.id],
      )
    ).rows[0].n;
  const box = (page: Page) =>
    page.getByLabel("Buscar por placa, nombre o teléfono");
  const hit = (page: Page, name: string) =>
    page.getByRole("link", { name: new RegExp(name) });

  // Typed, the whole number finds no one and says how: no check is spent.
  const lucia = await as(browser, t.reception);
  await lucia.goto("/app/clientes");
  const full = `1-0${a}-0${b}`;
  await expect(async () => {
    await box(lucia).fill("");
    await box(lucia).fill(full);
    await expect(lucia).toHaveURL(/\?q=[^&]+$/, { timeout: 1000 });
  }).toPass({ timeout: 20_000 });
  await expect(lucia.getByText(`Nadie con «${full}»`)).toBeVisible();
  await expect(box(lucia)).toHaveAccessibleDescription(
    "Toque Buscar para buscar por cédula.",
  );
  expect(await checks()).toBe(0);

  // «Buscar»: found by it, one check; its short groups are the same number, no second check.
  await lucia.getByRole("button", { name: "Buscar", exact: true }).click();
  await expect(lucia).toHaveURL(/&buscar=1$/);
  await expect(hit(lucia, "Irene Ñ Cédula")).toContainText(
    "Por la identificación",
  );
  await expect(box(lucia)).not.toHaveAccessibleDescription(
    "Toque Buscar para buscar por cédula.",
  );
  expect(await checks()).toBe(1);
  await box(lucia).fill(`1-${a}-${b}`);
  await box(lucia).press("Enter");
  await expect(lucia).toHaveURL(/&buscar=1$/);
  await expect(hit(lucia, "Irene Ñ Cédula")).toContainText(
    "Por la identificación",
  );
  expect(await checks()).toBe(1);

  // A passport reads like a plate: reception does not find by it, the owner does.
  await box(lucia).fill(passport);
  await box(lucia).press("Enter");
  await expect(lucia.getByText(`Nadie con «${passport}»`)).toBeVisible();
  expect(await checks()).toBe(1);
  const owner = await as(browser, t.owner);
  await owner.goto(
    `/app/clientes?${new URLSearchParams({ q: passport, buscar: "1" })}`,
  );
  await expect(hit(owner, "Paula Ñ Pasaporte")).toContainText(
    "Por la identificación",
  );
  await owner.goto(`/app/clientes?${new URLSearchParams({ q: passport })}`);
  await expect(owner.getByText(`Nadie con «${passport}»`)).toBeVisible();
});

test("a repeated phone is refused at its field, and «Usar ese cliente» opens the one who has it", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const t = await team("repe");
  const taken = mobile();
  const id = await customer(t, { name: "Begoña Núñez", phone: taken });
  await signIn(page, t.reception.email);
  await page.goto("/app/clientes/nuevo");
  await field(page, "Nombre completo").fill("Otra Persona Ñ");
  await field(page, "Teléfono").fill(shown(taken));
  await page.getByRole("button", { name: "Guardar cliente" }).click();
  const phoneField = field(page, "Teléfono");
  await expect(phoneField).toHaveAccessibleDescription(
    /Ya existe un cliente con este teléfono: Begoña Núñez\./,
  );
  await expect(field(page, "Nombre completo")).toHaveValue("Otra Persona Ñ");
  await page.getByRole("link", { name: "Usar ese cliente" }).click();
  await expect(page).toHaveURL(`/app/clientes/${id}`);
  await expect(
    page.getByRole("heading", { level: 1, name: "Begoña Núñez" }),
  ).toBeVisible();
  const { rows } = await db.query(
    "SELECT count(*)::int AS n FROM customers WHERE shop_id = $1",
    [t.shopId],
  );
  expect(rows[0].n).toBe(1);
});

test("an email another customer has is said as it is typed, with a link to them, in the new form and in the edit, and saved all the same", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const t = await team("correo");
  const shared = `pareja.${stamp()}@example.com`;
  const id = await customer(t, {
    name: "Begoña Núñez Quirós",
    phone: mobile(),
    email: shared,
  });
  const email = field(page, /^Correo/);
  await signIn(page, t.reception.email);
  await page.goto("/app/clientes/nuevo");
  await field(page, "Nombre completo").fill("Otra Persona Ñ");
  await field(page, "Teléfono").fill(shown(mobile()));
  await email.pressSequentially(` ${shared.toUpperCase()}`);
  await expect(email).toHaveAccessibleDescription(
    "Este correo también lo tiene Begoña Núñez Quirós.",
  );
  const who = page.getByRole("link", { name: "Begoña Núñez Quirós" });
  await expect(who).toHaveAttribute("href", `/app/clientes/${id}`);
  await shots(page, "correo-repetido");
  // It only says so: the link leaves a form with changes, and asks as any other.
  await who.click();
  await page
    .getByRole("dialog", { name: /^Tiene cambios sin guardar/ })
    .getByRole("button", { name: "Seguir editando" })
    .click();
  // Another address takes the notice away; the shared one is saved.
  await email.fill(`sola.${stamp()}@example.com`);
  await expect(who).toBeHidden();
  await email.fill(shared.toUpperCase());
  await expect(who).toBeVisible();
  await page.getByRole("button", { name: "Guardar cliente" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Otra Persona Ñ" }),
  ).toBeVisible();
  const { rows } = await db.query(
    "SELECT count(*)::int AS n FROM customers WHERE shop_id = $1 AND email = $2",
    [t.shopId, shared],
  );
  expect(rows[0].n).toBe(2);

  // The edit: never the customer themselves, the rest counted.
  await customer(t, { name: "Tercera Ñ", phone: mobile(), email: shared });
  await page.goto(`/app/clientes/${id}/editar`);
  await expect(email).toHaveValue(shared);
  await email.fill("");
  await email.fill(shared);
  await expect(email).toHaveAccessibleDescription(
    "Este correo también lo tienen Otra Persona Ñ y 1 cliente más.",
  );
});

test("a saved note edited once the scripts run, then a save the server refuses: the note keeps the edit, never the saved one", async ({
  page,
}) => {
  const t = await team("nota");
  const taken = mobile();
  await customer(t, { name: "Begoña Núñez", phone: taken });
  const id = await customer(t, {
    name: "Ana Ñ Nota",
    phone: mobile(),
    notes: "Nota guardada.",
  });
  await signIn(page, t.reception.email);
  await page.goto(`/app/clientes/${id}/editar`);
  // The scripts have run: «Número» waits for its type.
  await expect(field(page, "Número")).toBeDisabled();
  const notes = field(page, /^Notas/);
  await expect(notes).toHaveValue("Nota guardada.");
  await notes.fill("Nota editada.");
  await field(page, "Teléfono").fill(shown(taken));
  await page.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(field(page, "Teléfono")).toHaveAccessibleDescription(
    /Ya existe un cliente con este teléfono: Begoña Núñez\./,
  );
  await expect(notes).toHaveValue("Nota editada.");
});

test("each role's view: the owner sees everything, reception the last 4, a mechanic the name alone", async ({
  browser,
}) => {
  const t = await team("roles");
  // Last four that no year on the page can be.
  const cedula = `${fisica().slice(0, 5)}0907`;
  const number = mobile();
  const id = await customer(t, {
    name: "Zoraida Ñ Mora",
    phone: number,
    idNumber: cedula,
  });
  const full = `${cedula[0]}-${cedula.slice(1, 5)}-${cedula.slice(5)}`;

  const owner = await as(browser, t.owner);
  await owner.goto(`/app/clientes/${id}`);
  await expect(owner.getByText(full)).toBeVisible();
  await expect(owner.getByRole("heading", { name: "Historial" })).toBeVisible();
  await expect(
    owner.getByText(/Dueña roles agregó el cliente\./),
  ).toBeVisible();
  await expect(
    owner.getByRole("link", { name: "Editar cliente" }),
  ).toBeVisible();

  const reception = await as(browser, t.reception);
  await reception.goto(`/app/clientes/${id}`);
  await expect(reception.getByText(`•••• ${cedula.slice(-4)}`)).toBeVisible();
  await expect(reception.getByText(full)).toHaveCount(0);
  await expect(reception.getByText(shown(number))).toBeVisible();
  await expect(
    reception.getByRole("heading", { name: "Historial" }),
  ).toHaveCount(0);

  const mechanic = await as(browser, t.mechanic);
  await expect(
    mechanic.getByRole("navigation", { name: "Secciones" }).first(),
  ).not.toContainText("Clientes");
  await mechanic.goto("/app/clientes");
  await expect(mechanic.getByText(/Clientes es para Dueño/)).toBeVisible();
  await expect(mechanic.getByLabel(/Buscar/)).toHaveCount(0);
  await mechanic.goto("/app/clientes/nuevo");
  await expect(mechanic.getByText(/Clientes es para Dueño/)).toBeVisible();
  await expect(mechanic.getByLabel("Teléfono")).toHaveCount(0);
  // The name, never a contact (R12, answer 3).
  await mechanic.goto(`/app/clientes/${id}`);
  await expect(
    mechanic.getByRole("heading", { level: 1, name: "Zoraida Ñ Mora" }),
  ).toBeVisible();
  await expect(
    mechanic.getByText(/Los datos de contacto son para/),
  ).toBeVisible();
  // On their own: the header's email carries the clock, any four digits among them.
  const last4 = /(?<!\d)0907(?!\d)/;
  await expect(reception.getByText(last4).first()).toBeVisible();
  for (const secret of [shown(number), number, cedula, last4])
    await expect(mechanic.getByText(secret)).toHaveCount(0);
  await expect(
    mechanic.getByRole("link", { name: "Editar cliente" }),
  ).toHaveCount(0);
  await expect(
    mechanic.getByRole("heading", { name: "Historial" }),
  ).toHaveCount(0);
});

test("another shop's customers stay out of reach through the screens, and its server refuses a forged edit", async ({
  browser,
}) => {
  const a = await team("isla-a");
  const b = await team("isla-b");
  const theirs = await customer(a, { name: "Ñandú Ajeno", phone: mobile() });
  const ours = await customer(b, { name: "Ñandú Propio", phone: mobile() });
  const page = await as(browser, b.owner);
  for (const path of [
    `/app/clientes/${theirs}`,
    `/app/clientes/${theirs}/editar`,
  ]) {
    await page.goto(path);
    await expect(page.getByText("No encontramos esa página")).toBeVisible();
  }
  await page.goto("/app/clientes?q=ajeno");
  await expect(page.getByText("Nadie con «ajeno»")).toBeVisible();
  // The edit form of this shop's own customer, sent with the other shop's id: the screen cannot stop it.
  await page.goto(`/app/clientes/${ours}/editar`);
  await page
    .locator("form", {
      has: page.getByRole("button", { name: "Guardar cambios" }),
    })
    .evaluate((form, id) => {
      form.addEventListener("formdata", (e) =>
        (e as FormDataEvent).formData.set("customerId", id),
      );
    }, theirs);
  await field(page, "Nombre completo").fill("Robado Ñ");
  await page.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(
    toast(page, "alert", "Ese cliente ya no está en el taller."),
  ).toBeVisible();
  const { rows } = await db.query("SELECT name FROM customers WHERE id = $1", [
    theirs,
  ]);
  expect(rows).toEqual([{ name: "Ñandú Ajeno" }]);
});

test("without scripts: the search, a new customer, a repeated phone and an edit", async ({
  page,
}) => {
  const t = await team("sin");
  const taken = mobile();
  const existing = await customer(t, {
    name: "Begoña Sin Guion",
    phone: taken,
  });
  await signIn(page, t.reception.email);
  await page.route(NO_SCRIPTS, (r) => r.abort());

  await page.goto("/app/clientes");
  await page.getByLabel("Buscar por placa, nombre o teléfono").fill("begona");
  await page.getByRole("button", { name: "Buscar" }).click();
  await expect(page).toHaveURL(/\/app\/clientes\?q=begona&buscar=1$/);
  await expect(
    page.getByRole("link", { name: /Begoña Sin Guion/ }),
  ).toBeVisible();

  await page.goto("/app/clientes/nuevo");
  await page.getByText("Empresa", { exact: true }).click();
  await expect(field(page, "Razón social")).toBeVisible();
  await page.getByText("Persona", { exact: true }).click();
  await field(page, "Nombre completo").fill("Repetida Ñ");
  await field(page, "Teléfono").fill(taken);
  await page.getByRole("button", { name: "Guardar cliente" }).click();
  // The answer travels in a short cookie the address names, never with what was typed.
  await expect(page).toHaveURL(/\/app\/clientes\/nuevo\?respuesta=[\w-]+$/);
  expect(page.url()).not.toContain(taken);
  await expect(field(page, "Teléfono")).toHaveAccessibleDescription(
    /Ya existe un cliente con este teléfono: Begoña Sin Guion\./,
  );
  // What was sent comes back, kept apart from the address and the cookie (docs/forms.md).
  await expect(field(page, "Nombre completo")).toHaveValue("Repetida Ñ");
  await expect(page.getByText(/No se guardó: corrija lo marcado/)).toHaveCount(
    0,
  );
  await expect(
    page.getByRole("link", { name: "Usar ese cliente" }),
  ).toHaveAttribute("href", `/app/clientes/${existing}`);

  // A field's problem comes back too, shown at the field.
  await field(page, "Nombre completo").fill("Cédula Corta Ñ");
  await field(page, "Teléfono").fill(mobile());
  await page.getByLabel("Tipo").selectOption("cedula_fisica");
  await field(page, "Número").fill("12");
  await page.getByRole("button", { name: "Guardar cliente" }).click();
  await expect(page).toHaveURL(/\/app\/clientes\/nuevo\?respuesta=[\w-]+$/);
  await expect(field(page, "Número")).toHaveAccessibleDescription(
    /La cédula física tiene 9 dígitos/,
  );
  await expect(page.getByLabel("Tipo")).toHaveValue("cedula_fisica");
  await expect(field(page, "Número")).toHaveValue("12");

  await field(page, "Nombre completo").fill("Nueva Sin Guion Ñ");
  await field(page, "Teléfono").fill(mobile());
  await field(page, "Número").fill("1-0234-0567");
  await page.getByRole("button", { name: "Guardar cliente" }).click();
  await expect(page).toHaveURL(
    /\/app\/clientes\/[0-9a-f-]{36}\?aviso=cliente-agregado$/,
  );
  await expect(
    page.getByRole("heading", { level: 1, name: "Nueva Sin Guion Ñ" }),
  ).toBeVisible();

  await page.getByRole("link", { name: "Editar cliente" }).click();
  await field(page, /^Notas/).fill("Sin scripts.");
  await page.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(page).toHaveURL(/\?aviso=cliente-guardado$/);
  await expect(page.getByText("Sin scripts.")).toBeVisible();
});

// A refusal shows what was sent, cleared values included, never the saved ones (docs/forms.md).
for (const scripts of [true, false])
  test(`«Este fijo tiene WhatsApp» unchecked on an edit refused for its phone: the box still unchecked, ${scripts ? "with" : "without"} scripts`, async ({
    page,
  }) => {
    const t = await team(scripts ? "fijo" : "fijosin");
    const theirs = fixed();
    await customer(t, { name: "Begoña Ñ Fija", phone: theirs });
    const id = await customer(t, { name: "Ana Ñ Fija", phone: fixed() });
    await signIn(page, t.reception.email);
    if (!scripts) await page.route(NO_SCRIPTS, (r) => r.abort());
    await page.goto(`/app/clientes/${id}/editar`);
    const box = page.getByRole("checkbox", {
      name: "Este fijo tiene WhatsApp",
    });
    await expect(box).toBeChecked();
    await field(page, "Teléfono").fill(shown(theirs));
    await box.uncheck();
    await page.getByRole("button", { name: "Guardar cambios" }).click();
    await expect(field(page, "Teléfono")).toHaveAccessibleDescription(
      /Ya existe un cliente con este teléfono: Begoña Ñ Fija\./,
    );
    await expect(box).not.toBeChecked();
    const { rows } = await db.query(
      "SELECT has_whatsapp FROM customers WHERE id = $1",
      [id],
    );
    expect(rows[0].has_whatsapp).toBe(true);
  });
