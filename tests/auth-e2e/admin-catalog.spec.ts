import type { Locator, Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import pg from "pg";
import { brand } from "../../src/lib/brand";
import { applyFiles } from "../../tools/catalog/decisions.mjs";
import { loadCatalog } from "../../tools/db/catalog-loader.mjs";
import { signedInAdmin } from "../support/admin";
import { createAccount, named, signIn } from "../support/auth";
import { drafted } from "../support/edit-forms";
import { choose } from "../support/select";
import { shopWithOwner } from "../support/shops";
import { shots } from "../support/shots";
import { expect, test } from "../support/test";
import { toast } from "../support/toasts";
import { mobile, plateOf, serial, stamp } from "../support/unique";

// Administración's catalog (F2-L; docs/f2.md, "The catalog"): what the shops typed, the names no second source confirms, what is decided and its trail, with the scripts and without them.
const NO_SCRIPTS = "**/_next/static/chunks/**/*.js";
const db = new pg.Pool({ connectionString: process.env.DIRECT_URL });
// The makes and texts of each test, taken out after it: the review lists the whole catalog.
const made: string[] = [];
test.afterAll(async () => {
  for (const tag of made) {
    // The vehicles first: their history names the answers.
    await db.query(
      `DELETE FROM vehicles WHERE make_id LIKE '%' || $1 || '%' OR make_other ILIKE '%' || $1 || '%' OR model_other ILIKE '%' || $1 || '%'`,
      [tag],
    );
    await db.query(
      "DELETE FROM vehicle_catalog_decisions WHERE was ILIKE '%' || $1 || '%' OR make_name ILIKE '%' || $1 || '%'",
      [tag],
    );
    await db.query(
      "DELETE FROM vehicle_catalog_misses WHERE key ILIKE '%' || $1 || '%'",
      [tag],
    );
    for (const table of ["vehicle_models", "vehicle_makes"])
      await db.query(`DELETE FROM ${table} WHERE id LIKE '%' || $1 || '%'`, [
        tag,
      ]);
  }
  await db.end();
});
test.setTimeout(120_000);

const adminMail = () => `catalogo+${stamp()}@mechaboard.test`;
const tagged = () => {
  const tag = serial();
  made.push(tag);
  return tag;
};

type Car = {
  type: string;
  makeId?: string;
  makeOther?: string;
  modelId?: string;
  modelOther?: string;
};
// A shop whose vehicles were saved as the form saves them, by its owner.
async function shopOf(tag: string, cars: Car[]) {
  const email = `cat-adm-${tag}+${stamp()}@mechaboard.test`;
  await createAccount(email);
  await named(email, `Dueña Ñ ${tag}`);
  const owner = (
    await db.query<{ id: string }>(
      "SELECT id FROM auth.users WHERE email = lower($1)",
      [email],
    )
  ).rows[0].id;
  const name = `Taller Secreto ${tag}`;
  const { id } = await shopWithOwner(owner, {
    name,
    canton: "103",
    phone: "2222-3333",
  });
  const client = await db.connect();
  const vehicles: string[] = [];
  let customer = "";
  try {
    await client.query("BEGIN");
    await client.query("SELECT set_config('app.profile_id', $1, true)", [
      owner,
    ]);
    customer = (
      await client.query<{ id: string }>(
        "INSERT INTO customers (shop_id, kind, name, phone) VALUES ($1, 'person', $2, $3) RETURNING id",
        [id, `Clienta Ñ ${tag}`, `+506${mobile()}`],
      )
    ).rows[0].id;
    for (const c of cars)
      vehicles.push(
        (
          await client.query<{ id: string }>(
            `INSERT INTO vehicles (shop_id, customer_id, plate, type, make_id, make_other, model_id, model_other)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
            [
              id,
              customer,
              plateOf("CÑ"),
              c.type,
              c.makeId ?? null,
              c.makeOther ?? null,
              c.modelId ?? null,
              c.modelOther ?? null,
            ],
          )
        ).rows[0].id,
      );
    await client.query("COMMIT");
  } catch (e) {
    await client.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    client.release();
  }
  return { email, name, customer, vehicles };
}
/** A make whose names no second source confirms. */
async function makeOf(tag: string, suffix: string, names: string[]) {
  const id = `zz-${tag}-${suffix.toLowerCase()}`;
  const name = `Ñandú ${suffix} ${tag}`;
  await db.query("INSERT INTO vehicle_makes (id, name) VALUES ($1, $2)", [
    id,
    name,
  ]);
  for (const [i, n] of names.entries()) {
    await db.query(
      "INSERT INTO vehicle_models (id, make_id, name, unconfirmed) VALUES ($1, $2, $3, true)",
      [`${id}-${i}`, id, n],
    );
    await db.query(
      "INSERT INTO vehicle_model_types (model_id, type) VALUES ($1, 'motorcycle')",
      [`${id}-${i}`],
    );
  }
  return { id, name, model: (i: number) => `${id}-${i}` };
}
const typed = (id: string) =>
  db
    .query(
      "SELECT make_id, make_other, model_id, model_other FROM vehicles WHERE id = $1",
      [id],
    )
    .then((r) => r.rows[0]);
const part = (page: Page, name: string) =>
  page
    .getByRole("navigation", { name: "Partes del catálogo" })
    .getByRole("link", { name: new RegExp(`^${name}`) });
const row = (page: Page, text: string) =>
  page.getByRole("main").getByRole("listitem").filter({ hasText: text });
const button = (scope: Page | Locator, name: string | RegExp) =>
  scope.getByRole("button", { name, exact: typeof name === "string" });
// The page the router keeps hidden behind it has the same fields.
const field = (page: Page, label: string) =>
  page.getByLabel(label).filter({ visible: true });
// At each size: nothing past the page's width, and no button's words past its own.
async function sits(page: Page) {
  const own = page.viewportSize()!;
  for (const width of [360, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: own.height });
    const out = await page.evaluate((w) => {
      const found = document.documentElement.scrollWidth > w ? ["page"] : [];
      for (const b of document.querySelectorAll("main [data-slot=button]")) {
        const box = b.getBoundingClientRect();
        const range = document.createRange();
        range.selectNodeContents(b);
        const words = range.getBoundingClientRect();
        if (
          box.width &&
          Math.min(words.left - box.left, box.right - words.right) < 6
        )
          found.push(b.textContent!);
      }
      return found;
    }, width);
    expect(out, `${width} px`).toEqual([]);
  }
  await page.setViewportSize(own);
}
// Without the scripts a tap posts the page: the next one is read once it is there.
async function posted(page: Page, tap: Locator) {
  const landed = page.waitForEvent(
    "framenavigated",
    (f) => f === page.mainFrame(),
  );
  await tap.click();
  await landed;
  await page.waitForLoadState("load");
}

test("what the shops typed is added, matched or set aside, undone while not published, and the trail says who", async ({
  page,
}) => {
  const tag = tagged();
  const shop = await shopOf(tag, [
    { type: "motorcycle", makeOther: `Lifán ${tag}`, modelOther: "X1" },
    { type: "motorcycle", makeOther: `LIFAN ${tag}`, modelOther: "x-1" },
    { type: "motorcycle", makeOther: `Lifán ${tag}`, modelOther: "X1" },
    { type: "microbus", makeId: "toyota", modelOther: `Yarris ${tag}` },
    { type: "suv", makeOther: `no sé ${tag}` },
    { type: "automobile", makeId: "bmw", modelOther: `x55 ${tag}` },
  ]);
  await signedInAdmin(page, db, adminMail());
  await page
    .getByRole("link", { name: "Catálogo", exact: true })
    .filter({ visible: true })
    .first()
    .click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Catálogo" }),
  ).toBeVisible();

  // One group for both spellings, under the one typed most, with how often, and nothing of the shop.
  const moto = row(page, `Lifán ${tag} X1`);
  await expect(moto).toContainText("3 veces, con «Otra marca»");
  await expect(row(page, `Yarris ${tag}`)).toContainText(
    "1 vez, con «Otro modelo» de Toyota",
  );
  await expect(
    page.getByRole("region", { name: "Motocicleta" }).getByRole("listitem"),
  ).toContainText([`Lifán ${tag} X1`]);
  for (const secret of [shop.name, "Dueña Ñ", "Clienta Ñ", shop.email])
    await expect(page.locator("body")).not.toContainText(secret);
  await shots(page, "catalogo-por-decidir");
  await sits(page);

  // Added: a new make with its model, spelled as the shops will read it.
  await moto.getByRole("link", { name: /^Decidir/ }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: `Lifán ${tag} X1` }),
  ).toBeVisible();
  for (const secret of [shop.name, "Dueña Ñ", "Clienta Ñ", shop.email])
    await expect(page.locator("body")).not.toContainText(secret);
  await expect(page.getByRole("combobox", { name: "Marca" })).toHaveValue(
    `Lifán ${tag}`,
  );
  await expect(page.getByRole("main")).toContainText(
    "los vehículos guardados con este texto pasan al nombre que usted elija, si se ofrece para «Motocicleta», y su historial lo dice.",
  );
  await shots(page, "catalogo-decidir");
  await sits(page);
  const model = page.getByRole("textbox", { name: "Modelo" });
  await model.fill("");
  await button(page, "Agregar al catálogo").click();
  await expect(model).toHaveAccessibleDescription(/Falta el modelo\./);
  await model.fill("X 1");
  // A make that is no name is said at the make, not at the model.
  const make = page.getByRole("combobox", { name: "Marca" });
  await make.fill("···");
  await make.press("Tab");
  await button(page, "Agregar al catálogo").click();
  await expect(make).toHaveAccessibleDescription(/Escriba otro nombre/);
  await expect(model).not.toHaveAccessibleDescription(/Escriba otro nombre/);
  await make.fill(`Lifán ${tag}`);
  await make.press("Tab");
  await button(page, "Agregar al catálogo").click();
  await expect(toast(page, "status", /próxima versión/)).toBeVisible();
  await expect(page).toHaveURL(
    /\/admin\/catalogo(\?aviso=catalogo-agregado)?$/,
  );
  await expect(row(page, `Lifán ${tag} X1`)).toHaveCount(0);

  // Matched to a name the catalog has, offered for this type too.
  await row(page, `Yarris ${tag}`)
    .getByRole("link", { name: /^Decidir/ })
    .click();
  await model.fill("Yaris a medias");
  await field(page, "Buscar otro nombre").fill("Toyota Yaris");
  await button(page, "Buscar").click();
  await expect(page).toHaveURL(/buscar=Toyota\+Yaris$/);
  // What was being written to add it is still there.
  await expect(model).toHaveValue("Yaris a medias");
  const yaris = page
    .getByRole("listitem")
    .filter({ has: button(page, "Es este: Toyota Yaris") })
    .filter({ hasText: "Ofrecerlo también para «Microbús»" });
  // Why matching it alone would change nothing (DANOS3).
  await expect(yaris.first()).toContainText(
    /El Toyota Yaris está en el catálogo como «[^.]+», no como «Microbús»\. Puede que el taller eligiera mal el tipo\. Si este modelo también se vende como «Microbús», marque «Ofrecerlo también…»; si no, déjelo así/,
  );
  await yaris.getByRole("checkbox").first().check();
  await shots(page, "catalogo-buscar");
  await yaris
    .getByRole("button", { name: "Es este: Toyota Yaris", exact: true })
    .click();
  await expect(
    toast(page, "status", /Se ofrece también para ese tipo/),
  ).toBeVisible();

  // Matched to a name of another type and left so: its page says why nothing changes, and how to change it.
  await row(page, `x55 ${tag}`)
    .getByRole("link", { name: /^Decidir/ })
    .click();
  await field(page, "Buscar otro nombre").fill("BMW X5");
  await button(page, "Buscar").click();
  await page
    .getByRole("button", { name: "Es este: BMW X5", exact: true })
    .click();
  await expect(toast(page, "status", /./).first()).toBeVisible();
  await part(page, "Decididos").click();
  await row(page, `x55 ${tag}`).getByRole("link", { name: /^Ver/ }).click();
  await expect(page.getByRole("main")).toContainText(
    "El BMW X5 está en el catálogo como «SUV o todoterreno», no como «Automóvil». Puede que el taller eligiera mal el tipo. Si este modelo también se vende como «Automóvil», deshaga la respuesta y marque «Ofrecerlo también…».",
  );
  await page.goto("/admin/catalogo");

  // Set aside, then undone.
  await row(page, `no sé ${tag}`)
    .getByRole("link", { name: /^Decidir/ })
    .click();
  await button(page, "Dejar de lado").click();
  await expect(toast(page, "status", /Quedó de lado/)).toBeVisible();
  await part(page, "Decididos").click();
  await expect(row(page, `Lifán ${tag} X1`)).toContainText(
    `Se agrega Lifán ${tag} X 1, para «Motocicleta».`,
  );
  await expect(row(page, `Lifán ${tag} X1`)).toContainText("Falta publicarlo");
  await expect(row(page, `Yarris ${tag}`)).toContainText(
    "Es Toyota Yaris, y se ofrecerá también para «Microbús».",
  );
  await expect(row(page, `no sé ${tag}`)).not.toContainText("Falta publicarlo");
  await expect(page.getByRole("main")).toContainText(
    "y los vehículos guardados con esos textos pasan a su nombre.",
  );
  await shots(page, "catalogo-decididos");
  await sits(page);
  await row(page, `no sé ${tag}`).getByRole("link", { name: /^Ver/ }).click();
  await expect(page.getByRole("main")).toContainText(
    "Quedó de lado: no entra al catálogo.",
  );
  await expect(page.getByRole("main")).toContainText(
    "No cambia nada en los talleres: los vehículos conservan lo que escribieron.",
  );
  await shots(page, "catalogo-decidido");
  // With no connection first: its message goes with the answer that lands, though the address comes back the same (DANOS4).
  const lost = toast(page, "alert", /^No hay conexión/);
  await page.context().setOffline(true);
  await button(page, "Deshacer la respuesta").click();
  await expect(lost).toBeVisible();
  await page.context().setOffline(false);
  await button(page, "Deshacer la respuesta").click();
  await expect(toast(page, "status", "Respuesta deshecha.")).toBeVisible();
  await expect(lost).toHaveCount(0);
  await expect(button(page, "Dejar de lado")).toBeVisible();

  // Its trail, beside the invitations'.
  await page.goto("/admin/registro");
  await page
    .getByRole("navigation", { name: "Registros" })
    .getByRole("link", { name: /^Catálogo/ })
    .click();
  await expect(page).toHaveURL(/\/admin\/registro\/catalogo$/);
  // Every row, whatever else was answered meanwhile.
  await page.goto("/admin/registro/catalogo?mostrar=20");
  const log = page.getByRole("main");
  for (const line of [
    `Guillermo Ñ agregó «Lifán ${tag} X 1» al catálogo, para «Motocicleta». Lo habían escrito «Lifán ${tag} X1».`,
    `Guillermo Ñ respondió que «Toyota Yarris ${tag}» es Toyota Yaris, y lo ofrece también para «Microbús».`,
    `Guillermo Ñ dejó de lado «no sé ${tag}».`,
    `Guillermo Ñ deshizo la respuesta sobre «no sé ${tag}».`,
  ])
    await expect(log).toContainText(line);
  await shots(page, "catalogo-registro");
  await sits(page);

  // What a vehicle was saved with stays until a deploy publishes the answer.
  expect(await typed(shop.vehicles[0])).toEqual({
    make_id: null,
    make_other: `Lifán ${tag}`,
    model_id: null,
    model_other: "X1",
  });
});

test("an answer from a page another tab left behind is refused, and says so", async ({
  page,
  context,
}) => {
  const tag = tagged();
  await shopOf(tag, [{ type: "suv", makeOther: `Raro ${tag}` }]);
  const make = await makeOf(tag, "Uno", ["Alfa", "Beta"]);
  await signedInAdmin(page, db, adminMail());
  await page.goto("/admin/catalogo");
  await row(page, `Raro ${tag}`)
    .getByRole("link", { name: /^Decidir/ })
    .click();
  await expect(button(page, "Dejar de lado")).toBeVisible();
  const other = await context.newPage();
  await other.goto(page.url());
  await button(other, "Dejar de lado").click();
  await expect(toast(other, "status", /Quedó de lado/)).toBeVisible();
  await button(page, "Dejar de lado").click();
  await expect(
    toast(page, "status", /Eso se respondió en otra pestaña/),
  ).toBeVisible();
  await expect(button(page, "Deshacer la respuesta")).toBeVisible();

  // A name too: the other tab's answer shows, and nothing is written over it.
  const names = `/admin/catalogo/nombres?marca=${make.id}`;
  await page.goto(names);
  await other.goto(names);
  await button(other, "Quitar: Alfa").click();
  await expect(button(other, "Quitar: Alfa")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await button(page, /que quedan están bien/).click();
  await expect(
    toast(page, "status", /Eso se respondió en otra pestaña/),
  ).toBeVisible();
  await expect(button(page, "Quitar: Alfa")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(button(page, "Está bien: Beta")).toHaveAttribute(
    "aria-pressed",
    "false",
  );
});

test("the names are answered a make at a time, with what is left; one in use is never removed", async ({
  page,
}) => {
  const tag = tagged();
  const make = await makeOf(tag, "Uno", ["Alfa", "Beta", "Gama", "Zeta"]);
  await makeOf(tag, "Dos", ["Omega"]);
  await shopOf(tag, [
    { type: "motorcycle", makeId: make.id, modelId: make.model(1) },
  ]);
  await signedInAdmin(page, db, adminMail());
  // The part opens on a make with names left, and says which in its address.
  await page.goto("/admin/catalogo");
  await part(page, "Nombres").click();
  await expect(page).toHaveURL(/\/admin\/catalogo\/nombres\?marca=[a-z0-9-]+$/);

  await page.goto(`/admin/catalogo/nombres?marca=${make.id}`);
  const main = page.getByRole("main");
  await expect(
    page.getByRole("heading", { level: 2, name: make.name }),
  ).toBeVisible();
  await expect(main).toContainText("Quedan 4 de 4");
  // The whole catalog's count is its tab's, in the same face.
  const whole = main.getByText(/^\d+ de \d+$/).last();
  await expect(whole).toHaveCSS("font-family", /shoulders/i);
  await expect(part(page, "Nombres")).toContainText(
    (await whole.innerText()).split(" ")[0],
  );
  await expect(main).toContainText("Ninguna otra fuente conoce esta marca.");
  await shots(page, "catalogo-nombres");
  await sits(page);

  const alfa = button(page, "Está bien: Alfa");
  // With no connection first, on another name: what it said goes with the answer that lands.
  const lost = toast(page, "alert", /^No hay conexión/);
  await page.context().setOffline(true);
  await button(page, "Está bien: Gama").click();
  await expect(lost).toBeVisible();
  await page.context().setOffline(false);
  await alfa.click();
  await expect(alfa).toHaveAttribute("aria-pressed", "true");
  await expect(alfa).toBeFocused();
  await expect(lost).toHaveCount(0);
  await expect(main).toContainText("Quedan 3 de 4");
  // Pressed again, undone.
  await alfa.click();
  await expect(alfa).toHaveAttribute("aria-pressed", "false");
  await expect(main).toContainText("Quedan 4 de 4");

  // In use: no «Quitar», and why.
  const beta = row(page, "Beta");
  await expect(beta).toContainText("En uso");
  await expect(beta).toContainText(
    "Sin respuesta. Un vehículo lo usa: no se puede quitar.",
  );
  await expect(button(page, "Quitar: Beta")).toHaveCount(0);

  // Corrected, there too; its address keeps what was typed over a reload.
  await page.getByRole("link", { name: "Corregir: Beta" }).click();
  await expect(page).toHaveURL(/corregir=/);
  const correct = field(page, "Nombre correcto");
  await expect(correct).toHaveValue("Beta");
  await expect(correct).toHaveAccessibleDescription(
    "Los vehículos que lo usan pasan a decir el nombre corregido.",
  );
  await correct.fill("···");
  await button(page, "Guardar el nombre").click();
  await expect(correct).toHaveAccessibleDescription(/Escriba otro nombre/);
  await correct.fill("Beta Ñ");
  await shots(page, "catalogo-corregir");
  await sits(page);
  await drafted(page, "Beta Ñ");
  await page.reload();
  await expect(correct).toHaveValue("Beta Ñ");
  await button(page, "Guardar el nombre").click();
  await expect(beta).toContainText(
    "Pasa a ser «Beta Ñ» con la próxima versión.",
  );
  await expect(correct).toHaveCount(0);
  await expect(
    page.getByRole("link", { name: "Corregir: Beta" }),
  ).toBeFocused();

  await button(page, "Quitar: Gama").click();
  await expect(row(page, "Gama")).toContainText(
    "Sale del catálogo con la próxima versión.",
  );
  await button(page, "Los 2 que quedan están bien").click();
  await expect(main).toContainText("Marca lista");
  await shots(page, "catalogo-nombres-lista");
  await sits(page);
  await expect(page.getByRole("link", { name: /^Seguir con / })).toBeVisible();

  // The other makes, one tap away.
  await page.getByText(/^Las \d+ marcas$/).click();
  await shots(page, "catalogo-marcas-abiertas");
  await page
    .getByRole("link", { name: new RegExp(`^Ñandú Dos ${tag}`) })
    .click();
  await expect(main).toContainText("Queda 1 de 1");

  await page.goto("/admin/registro/catalogo?mostrar=20");
  for (const line of [
    `Guillermo Ñ deshizo la respuesta sobre el nombre ${make.name} Alfa.`,
    `Guillermo Ñ corrigió el nombre ${make.name} Beta: pasa a ser ${make.name} Beta Ñ.`,
    `Guillermo Ñ quitó del catálogo el nombre ${make.name} Gama.`,
    `Guillermo Ñ dijo que el nombre ${make.name} Zeta está bien.`,
  ])
    await expect(main).toContainText(line);
});

type File = Parameters<typeof applyFiles>[1][number];
/** Deploys each file it is given after the ones before, as the build and the load do, with this test's names alone; what the catalog had goes back after. */
async function publishing(
  tag: string,
  run: (publish: (file: File) => Promise<void>) => Promise<void>,
) {
  const [was] = (
    await db.query<{ version: string; decided: string | null; merges: object }>(
      "SELECT version, decided, merges FROM vehicle_catalog_state",
    )
  ).rows;
  const files: File[] = [];
  const own = (id: string) => id.includes(tag);
  const publish = async (file: File) => {
    files.push({
      ...file,
      after: files.at(-1)?.upto ?? null,
      add: file.add.filter((a) => own(a.id)),
      offer: file.offer.filter((o) => own(o.model)),
      rename: Object.fromEntries(
        Object.entries(file.rename).filter(([id]) => own(id)),
      ),
      remove: file.remove.filter(own),
    });
    const { problems, ...built } = applyFiles(
      { makes: [], models: [], merges: { models: {} } },
      files,
    );
    expect(problems).toEqual([]);
    const client = await db.connect();
    try {
      await client.query("BEGIN");
      await loadCatalog(
        client,
        { ...built, version: `${was.version}-${tag}-${files.length}` },
        { scope: files.flatMap((f) => f.add.map((a) => a.makeId)) },
      );
      await client.query("COMMIT");
    } catch (e) {
      await client.query("ROLLBACK").catch(() => {});
      files.pop();
      throw e;
    } finally {
      client.release();
    }
  };
  try {
    await run(publish);
  } finally {
    await db.query(
      "UPDATE vehicle_catalog_state SET version = $1, decided = $2, merges = $3",
      [was.version, was.decided, was.merges],
    );
  }
}

const volador = (make: string) => {
  const makeId = make.toLowerCase().replace(" ", "");
  return {
    id: `${makeId}-volador-added`,
    type: "motorcycle",
    makeId,
    make,
    model: "Volador",
  };
};
/** «Descargar lo decidido», in the part that has it. */
async function downloaded(page: Page) {
  await part(page, "Decididos").click();
  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: "Descargar lo decidido" }).click();
  const file = await download;
  const text = readFileSync(await file.path(), "utf8");
  return {
    text,
    name: file.suggestedFilename(),
    file: JSON.parse(text) as File,
  };
}

test("what is decided downloads as a file of names alone; its deploy publishes it and moves its vehicle, and the name is corrected or removed in Nombres", async ({
  page,
  browser,
}) => {
  const tag = tagged();
  const make = `Quetzal ${tag}`;
  const shop = await shopOf(tag, [
    { type: "motorcycle", makeOther: make, modelOther: "Volador" },
  ]);
  await signedInAdmin(page, db, adminMail());
  await page.goto("/admin/catalogo");
  await row(page, make)
    .getByRole("link", { name: /^Decidir/ })
    .click();
  await button(page, "Agregar al catálogo").click();
  await expect(toast(page, "status", /próxima versión/)).toBeVisible();
  const { text, name, file } = await downloaded(page);
  expect(name).toBe(`decisions-${file.upto.slice(0, 8)}.json`);
  expect(file.add).toContainEqual(volador(make));
  for (const secret of [shop.name, "Dueña Ñ", "Clienta Ñ", "Guillermo Ñ"])
    expect(text).not.toContain(secret);

  await publishing(tag, async (publish) => {
    await publish(file);
    // Published: it no longer waits, and cannot be undone.
    await page.reload();
    await expect(row(page, `${make} Volador`)).toContainText("Publicado");
    await row(page, `${make} Volador`)
      .getByRole("link", { name: /^Ver/ })
      .click();
    await expect(
      page.getByRole("heading", { level: 1, name: `${make} Volador` }),
    ).toBeVisible();
    await expect(page.getByRole("main")).toContainText(
      `${make} Volador ya está en el catálogo, para «Motocicleta».`,
    );
    await expect(page.getByRole("main")).toContainText(
      "Ya se publicó: los vehículos guardados con este texto pasaron a ese nombre. Los que se guarden después pasan con la próxima versión. Esta respuesta no se puede deshacer.",
    );
    await expect(button(page, "Deshacer la respuesta")).toHaveCount(0);
    await shots(page, "catalogo-publicado");
    await sits(page);
    // Its shop reads what the vehicle had and has; Administración, that one uses the name.
    const [car] = shop.vehicles;
    const added = volador(make);
    expect(await typed(car)).toEqual({
      make_id: added.makeId,
      make_other: null,
      model_id: added.id,
      model_other: null,
    });
    const owner = await (await browser.newContext()).newPage();
    await signIn(owner, shop.email);
    await owner.goto(`/app/vehiculos/${car}`);
    await expect(
      owner.getByRole("region", { name: "Historial" }).getByRole("listitem"),
    ).toContainText([
      `${brand.name} pasó «${make} Volador», escrito a mano, a la lista de marcas y modelos: ahora tiene ese mismo nombre de la lista.`,
      "agregó el vehículo",
    ]);
    await shots(owner, "vehiculo-en-el-catalogo");
    await sits(owner);
    await owner.context().close();
    // Its name is reviewed as any other; removed there, its group waits for an answer again.
    await page.getByRole("link", { name: "en Nombres" }).click();
    await expect(button(page, "Está bien: Volador")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    const names = `/admin/catalogo/nombres?marca=${added.makeId}`;
    await db.query(
      "UPDATE vehicles SET make_id = NULL, make_other = $2, model_id = NULL, model_other = 'Volador' WHERE id = $1",
      [car, make],
    );
    await page.goto(names);
    await button(page, "Quitar: Volador").click();
    await expect(row(page, "Volador")).toContainText(
      "Sale del catálogo con la próxima versión.",
    );
    await part(page, "Por decidir").click();
    await expect(row(page, `${make} Volador`)).toBeVisible();

    // Downloaded so, and undone after: that file is refused, and the name stays as the screen says.
    const removed = await downloaded(page);
    await expect(page.getByRole("main")).toContainText(
      "Si después cambia una respuesta, descárguelo de nuevo.",
    );
    await sits(page);
    await page.goto(names);
    const out = button(page, "Quitar: Volador");
    await out.click();
    await expect(out).toHaveAttribute("aria-pressed", "false");
    await expect(publish(removed.file)).rejects.toThrow(
      "answered again over «Volador»",
    );
    await page.reload();
    await expect(row(page, "Volador")).toContainText("Sin respuesta.");
    // Removed again and downloaded again, it goes, and its group waits for an answer.
    await out.click();
    await expect(out).toHaveAttribute("aria-pressed", "true");
    await publish((await downloaded(page)).file);
    await page.goto(names);
    await expect(row(page, "Volador")).toHaveCount(0);
    await part(page, "Por decidir").click();
    await expect(row(page, `${make} Volador`)).toBeVisible();
    // The vehicle its shop typed again keeps its text, whatever a later deploy publishes.
    expect(await typed(shop.vehicles[0])).toMatchObject({
      make_id: null,
      make_other: make,
      model_other: "Volador",
    });
  });
});

test("a new make reaches a shop's form through the catalog's version", async ({
  page,
}) => {
  const tag = tagged();
  const make = `Quetzal ${tag}`;
  const shop = await shopOf(tag, []);
  await signIn(page, shop.email);
  await publishing(tag, async (publish) => {
    await publish({
      after: null,
      upto: randomUUID(),
      add: [volador(make)],
      offer: [],
      rename: {},
      remove: [],
    });
    // A server reads the version again once a minute (src/server/modules/customers/catalog.ts).
    await expect(async () => {
      await page.goto(`/app/clientes/${shop.customer}/vehiculos/nuevo`);
      await choose(page, "Tipo de vehículo", "Motocicleta");
      await page.getByRole("combobox", { name: /^Marca/ }).fill("Quetzal");
      await expect(
        page.getByRole("option", { name: make, exact: true }),
      ).toBeVisible({ timeout: 2000 });
    }).toPass({ timeout: 80_000, intervals: [5000] });
  });
});

test("without scripts: a group is added, matched, set aside and undone; a name corrected, confirmed and removed", async ({
  page,
}) => {
  const tag = tagged();
  await shopOf(tag, [
    { type: "motorcycle", makeOther: `Zafiro ${tag}`, modelOther: "Uno" },
    { type: "microbus", makeId: "toyota", modelOther: `Yarris ${tag}` },
    { type: "suv", makeOther: `Raro ${tag}` },
  ]);
  const make = await makeOf(tag, "Uno", ["Alfa", "Beta", "Gama"]);
  await signedInAdmin(page, db, adminMail());
  await page.route(NO_SCRIPTS, (r) => r.abort());
  await page.goto("/admin/catalogo");
  await posted(page, row(page, `Zafiro ${tag}`).getByRole("link"));

  // A refusal comes back to its field, with what was sent.
  await expect(page.locator("select[name=make]")).toHaveValue("otra");
  // The select is an arrow by its field; its options are still read.
  await expect(page.locator("select[name=make] option").first()).not.toHaveCSS(
    "color",
    "rgba(0, 0, 0, 0)",
  );
  await expect(field(page, "Nombre de la marca nueva")).toHaveValue(
    `Zafiro ${tag}`,
  );
  await shots(page, "catalogo-decidir-sin-scripts");
  await sits(page);
  const model = page.getByRole("textbox", { name: "Modelo" });
  await model.fill("···");
  await posted(page, button(page, "Agregar al catálogo"));
  await expect(model).toHaveAccessibleDescription(/Escriba otro nombre/);
  await expect(model).toHaveValue("···");
  await model.fill("Uno Ñ");
  await posted(page, button(page, "Agregar al catálogo"));
  await expect(page).toHaveURL(/aviso=catalogo-agregado$/);
  await expect(toast(page, "status", /próxima versión/)).toBeVisible();

  await posted(page, row(page, `Yarris ${tag}`).getByRole("link"));
  await field(page, "Buscar otro nombre").fill("Toyota Yaris");
  await posted(page, button(page, "Buscar"));
  await posted(
    page,
    page.getByRole("button", { name: "Es este: Toyota Yaris", exact: true }),
  );
  await expect(page).toHaveURL(/aviso=catalogo-relacionado$/);

  await posted(page, row(page, `Raro ${tag}`).getByRole("link"));
  await posted(page, button(page, "Dejar de lado"));
  await expect(page).toHaveURL(/aviso=catalogo-de-lado$/);
  await posted(page, part(page, "Decididos"));
  await posted(page, row(page, `Raro ${tag}`).getByRole("link"));
  await posted(page, button(page, "Deshacer la respuesta"));
  await expect(page).toHaveURL(/aviso=catalogo-deshecho$/);
  await expect(button(page, "Dejar de lado")).toBeVisible();

  // One typed with no type has no «Agregarlo» to say a refusal: the page says it.
  const { rows: old } = await db.query<{ entry: string }>(
    `INSERT INTO vehicle_catalog_misses (key, make_other) VALUES ('sin tipo ' || $1, 'Sin tipo ' || $1)
     RETURNING md5(concat_ws('|', '', '', app.catalog_key(make_other), ''))::uuid AS entry`,
    [tag],
  );
  await page.goto(`/admin/catalogo/${old[0].entry}`);
  await expect(page.getByRole("main")).toContainText(
    "Se escribió sin tipo de vehículo",
  );
  await page
    .locator("form", { has: button(page, "Dejar de lado") })
    .locator("input[name=shown]")
    .evaluate((el: HTMLInputElement) => (el.value = "x"));
  await posted(page, button(page, "Dejar de lado"));
  await expect(
    toast(page, "alert", "No pudimos guardar el cambio."),
  ).toBeVisible();

  await page.goto(`/admin/catalogo/nombres?marca=${make.id}`);
  await posted(page, button(page, "Está bien: Alfa"));
  await expect(page).toHaveURL(new RegExp(`#nombre-${make.model(0)}$`));
  await expect(button(page, "Está bien: Alfa")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await posted(page, page.getByRole("link", { name: "Corregir: Beta" }));
  await field(page, "Nombre correcto").fill("···");
  await posted(page, button(page, "Guardar el nombre"));
  await expect(field(page, "Nombre correcto")).toHaveValue("···");
  await expect(field(page, "Nombre correcto")).toHaveAccessibleDescription(
    /Escriba otro nombre/,
  );
  await shots(page, "catalogo-corregir-sin-scripts");
  await sits(page);
  await field(page, "Nombre correcto").fill("Beta Ñ");
  await posted(page, button(page, "Guardar el nombre"));
  await expect(row(page, "Beta")).toContainText("Pasa a ser «Beta Ñ»");
  await expect(field(page, "Nombre correcto")).toHaveCount(0);
  await posted(page, button(page, "Quitar: Gama"));
  await expect(page.getByRole("main")).toContainText("Marca lista");
});

test("only the platform's admin: a shop's owner finds no page, no file, and the server refuses the answer sent by hand", async ({
  page,
  browser,
}) => {
  const tag = tagged();
  const shop = await shopOf(tag, [{ type: "suv", makeOther: `Ajeno ${tag}` }]);
  const admin = adminMail();
  await signedInAdmin(page, db, admin);
  await page.goto("/admin/catalogo");
  await row(page, `Ajeno ${tag}`)
    .getByRole("link", { name: /^Decidir/ })
    .click();
  await expect(button(page, "Dejar de lado")).toBeVisible();
  const at = page.url();
  // The admin's own request, held before it reaches the server.
  let sent: { headers: Record<string, string>; body: Buffer } | null = null;
  await page.route(at, async (r) => {
    if (r.request().method() !== "POST") return r.fallback();
    sent = {
      headers: await r.request().allHeaders(),
      body: r.request().postDataBuffer()!,
    };
    await r.abort();
  });
  await button(page, "Dejar de lado").click();
  await expect.poll(() => sent).not.toBeNull();
  await page.unroute(at);

  const owner = await (await browser.newContext()).newPage();
  await signIn(owner, shop.email);
  for (const path of [
    "/admin/catalogo",
    new URL(at).pathname,
    "/admin/catalogo/nombres",
    "/admin/catalogo/decididos",
    "/admin/registro/catalogo",
  ]) {
    await owner.goto(path);
    await expect(
      owner.getByRole("heading", {
        level: 1,
        name: "No encontramos esa página",
      }),
    ).toBeVisible();
    await expect(owner.locator("body")).not.toContainText(tag);
  }
  const file = (from: Page) =>
    from.evaluate(async () => {
      const r = await fetch("/admin/catalogo/decididos/archivo");
      return [
        r.status,
        r.redirected ? new URL(r.url).pathname : await r.text(),
      ];
    });
  expect(await file(owner)).toEqual([200, "/admin/seguridad"]);

  const { headers, body } = sent!;
  const kept = Object.fromEntries(
    Object.entries(headers).filter(([k]) =>
      /^(next-action|next-router-state-tree|content-type|accept)$/.test(k),
    ),
  );
  // From each one's own page: a request outside the browser does not know this project's host.
  const byHand = (from: Page) =>
    from.evaluate(
      async ([to, h, b]) => {
        const bytes = Uint8Array.from(atob(b), (c) => c.charCodeAt(0));
        await fetch(to, { method: "POST", headers: h, body: bytes });
      },
      [new URL(at).pathname, kept, body.toString("base64")] as const,
    );
  await byHand(owner);
  const answers = () =>
    db
      .query(
        "SELECT count(*)::int AS n FROM vehicle_catalog_decisions WHERE was LIKE '%' || $1",
        [tag],
      )
      .then((r) => r.rows[0].n);
  expect(await answers()).toBe(0);

  // Off the list, the second factor alone opens nothing: neither the file nor the answer.
  const { rows: listed } = await db.query<{ profile_id: string }>(
    `DELETE FROM platform_admins WHERE profile_id =
       (SELECT id FROM auth.users WHERE email = $1) RETURNING profile_id`,
    [admin],
  );
  expect(await file(page)).toEqual([404, ""]);
  await byHand(page);
  expect(await answers()).toBe(0);
  // The same bytes from the admin are an answer: what refused them is who they are.
  await db.query("INSERT INTO platform_admins (profile_id) VALUES ($1)", [
    listed[0].profile_id,
  ]);
  await byHand(page);
  expect(await answers()).toBe(1);
});
