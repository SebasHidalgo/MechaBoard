import { readFile } from "node:fs/promises";
import type { Page } from "@playwright/test";
import { strFromU8, unzipSync } from "fflate";
import pg from "pg";
import { signIn } from "../support/auth";
import { arranged, type Team } from "../support/damages";
import { fits } from "../support/fits";
import { delivered } from "../support/delivered";
import { linked } from "../support/link-code";
import { hears } from "../support/live";
import { expect, test } from "../support/test";
import { toast } from "../support/toasts";
import { fisica, stamp } from "../support/unique";

// «Borrar cliente» (docs/f2.md, R16, F2-K): the owner's page, what it says before, the name typed to confirm, and what everyone else sees.

const db = new pg.Pool({ connectionString: process.env.DIRECT_URL });
test.afterAll(() => db.end());
const arrange = arranged(db);
const scripts = "**/_next/static/chunks/**/*.js";
const NAME = "Dora Ñ Daños";

// A customer with every kind of data, and a reception waiting for their acceptance; their vehicle already left (docs/f3.md, R8).
async function customer(t: Team) {
  const { id } = await linked(arrange, t);
  const { rows } = await db.query<{ customer_id: string; number: number }>(
    "SELECT customer_id, number FROM receptions WHERE id = $1",
    [id],
  );
  const customerId = rows[0].customer_id;
  const cedula = fisica();
  await db.query(
    "UPDATE customers SET id_type = 'cedula_fisica', id_number = $2, notes = 'Nota de Dora' WHERE id = $1",
    [customerId, cedula],
  );
  await delivered({ customer: customerId });
  return { id: customerId, reception: id, number: rows[0].number, cedula };
}
const url = (id: string) => `/app/clientes/${id}`;
const field = (page: Page) =>
  page.getByRole("textbox", {
    name: "Para confirmar, escriba el nombre del cliente",
  });

test("the owner erases a customer: what goes and stays is said first, the name confirms, and everyone with them open sees it", async ({
  page,
  browser,
}) => {
  const t = await arrange.team("borrar");
  const c = await customer(t);
  // Reception, with the customer, their pending reception and Inicio open.
  const others = await browser.newContext();
  const open = async (path: string) => {
    const p = await others.newPage();
    await p.goto(path);
    return p;
  };
  const first = await others.newPage();
  await signIn(first, t.reception.email);
  await first.close();
  const theirs = await open(url(c.id));
  const pending = await open(`/app/recepciones/${c.reception}`);
  const inicio = await open("/app");
  // Two forms of theirs, one with something typed.
  const editing = await open(`${url(c.id)}/editar`);
  const adding = await open(`${url(c.id)}/vehiculos/nuevo`);
  await editing
    .getByRole("textbox", { name: "Notas" })
    .fill("Una nota sin guardar");
  await expect(adding.locator("main")).toContainText(`De ${NAME}`);
  await expect(theirs.getByRole("heading", { name: NAME })).toBeVisible();
  await expect(pending.getByText("El cliente aún no acepta")).toBeVisible();
  const waiting = inicio.getByRole("region", { name: "Esperan aceptación" });
  await expect(waiting).toContainText(NAME);
  for (const open of [theirs, pending, editing, adding])
    await hears(open, ":customers");
  await hears(inicio, ":receptions");

  await signIn(page, t.owner.email);
  await page.goto(url(c.id));
  await page.getByRole("link", { name: "Borrar cliente" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Borrar cliente" }),
  ).toBeVisible();
  const part = (name: string) => page.getByRole("region", { name });
  await expect(part("Se borra de una vez")).toContainText(
    "Su nombre, teléfono, correo, identificación",
  );
  await expect(part("Queda guardado aparte, como respaldo")).toContainText(
    "Solo lo ven el Dueño y Administración.",
  );
  await expect(part("Queda sin nombre")).toContainText(
    "1 recepción espera que el cliente acepte: ya no se podrá aceptar.",
  );
  await expect(part("Queda sin nombre")).toContainText(
    "Se encuentran por la placa",
  );
  await expect(page.getByText("No se puede deshacer")).toBeVisible();

  // Another name is said at the field and opens no dialog.
  await field(page).fill("Dora");
  await page.getByRole("button", { name: "Borrar para siempre" }).click();
  await expect(
    page.getByText("No es el nombre de este cliente. Escríbalo como aparece."),
  ).toBeVisible();
  await expect(field(page)).toBeFocused();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await field(page).fill(" dora  ñ DAÑOS ");
  await page.getByRole("button", { name: "Borrar para siempre" }).click();
  const dialog = page.getByRole("dialog", {
    name: `¿Borrar los datos de ${NAME}?`,
  });
  await expect(dialog).toContainText("No se puede deshacer");
  await dialog.getByRole("button", { name: "Sí, borrar" }).click();
  await expect(page).toHaveURL(new RegExp(`${url(c.id)}(\\?|$)`));
  await expect(
    toast(page, "status", "Se borraron los datos del cliente."),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { level: 1, name: "Cliente borrado" }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "Borrar cliente" })).toHaveCount(
    0,
  );

  // No one reloads: each page says it by itself.
  await expect(
    theirs.getByRole("heading", { level: 1, name: "Cliente borrado" }),
  ).toBeVisible();
  await expect(theirs.locator("main")).not.toContainText("Dora");
  for (const form of [editing, adding]) {
    await expect(
      form.getByText("Este cliente fue borrado").first(),
    ).toBeVisible();
    await expect(form.locator("main")).not.toContainText("Dora");
  }
  await expect(pending.getByText("Quedó sin aceptar").first()).toBeVisible();
  await expect(pending.getByText("Pendiente de aceptación")).toHaveCount(0);
  await expect(pending.locator("main")).not.toContainText("Dora");
  await expect(waiting).toContainText("Ninguna.");
  await expect(waiting).not.toContainText("Dora");

  // Equipo's Historial: who and when, never which customer.
  await page.goto("/app/ajustes/equipo/historial");
  const line = page
    .getByRole("listitem")
    .filter({ hasText: "borró los datos de un cliente." });
  await expect(line).toHaveCount(1);
  await expect(line).toContainText(t.owner.name);
  for (const gone of ["Dora", c.cedula, "R-"])
    await expect(line).not.toContainText(gone);
  await others.close();
});

test("the owner downloads a customer's data, before the scripts and from «Borrar cliente» too", async ({
  page,
}) => {
  const t = await arrange.team("bajar");
  const c = await customer(t);
  await signIn(page, t.owner.email);
  await page.route(scripts, (r) => r.abort());
  for (const path of [url(c.id), `${url(c.id)}/borrar`]) {
    await page.goto(path);
    const [file] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("link", { name: "Descargar sus datos" }).click(),
    ]);
    expect(file.suggestedFilename()).toMatch(
      /^datos-del-cliente-\d{4}-\d{2}-\d{2}\.zip$/,
    );
    const zip = unzipSync(await readFile(await file.path()));
    const data = JSON.parse(strFromU8(zip["datos.json"]));
    expect(data.cliente.nombre).toBe(NAME);
    expect(data.recepciones).toHaveLength(1);
  }
});

test("no other role is offered it, and its page says whose it is", async ({
  page,
}) => {
  const t = await arrange.team("borrarrol");
  const c = await customer(t);
  for (const who of [t.admin, t.reception, t.mechanic]) {
    await page.context().clearCookies();
    await signIn(page, who.email);
    await page.goto(url(c.id));
    await expect(page.getByRole("heading", { name: NAME })).toBeVisible();
    await expect(
      page.getByRole("link", { name: /Borrar cliente|Descargar sus datos/ }),
      who.name,
    ).toHaveCount(0);
    expect(
      (await page.request.get(`${url(c.id)}/exportar`)).status(),
      who.name,
    ).toBe(404);
    await page.goto(`${url(c.id)}/borrar`);
    await expect(
      page.getByText("Borrar un cliente es para el Dueño"),
    ).toBeVisible();
    await expect(field(page)).toHaveCount(0);
  }
});

test("without scripts, the page is the confirmation: a wrong name comes back at its field, the right one erases", async ({
  page,
}) => {
  const t = await arrange.team("borrarsin");
  const c = await customer(t);
  await signIn(page, t.owner.email);
  await page.route(scripts, (r) => r.abort());
  await page.goto(`${url(c.id)}/borrar`);
  await field(page).fill("Otra persona");
  await page.getByRole("button", { name: "Borrar para siempre" }).click();
  await expect(page).toHaveURL(/respuesta=/);
  await expect(
    page.getByText("No es el nombre de este cliente. Escríbalo como aparece."),
  ).toBeVisible();
  await expect(field(page)).toHaveValue("Otra persona");
  await field(page).fill(NAME);
  await page.getByRole("button", { name: "Borrar para siempre" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Cliente borrado" }),
  ).toBeVisible();
});

test("renamed while the dialog is open: nothing is erased, the page shows the new name and says why", async ({
  page,
}) => {
  const t = await arrange.team("borrarnombre");
  const c = await customer(t);
  await signIn(page, t.owner.email);
  await page.goto(`${url(c.id)}/borrar`);
  await field(page).fill(NAME);
  await page.getByRole("button", { name: "Borrar para siempre" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await db.query("UPDATE customers SET name = 'Lía Ñ Nueva' WHERE id = $1", [
    c.id,
  ]);
  await page.getByRole("button", { name: "Sí, borrar" }).click();
  await expect(
    toast(
      page,
      "status",
      "El nombre de este cliente cambió mientras tanto. Escríbalo como aparece ahora.",
    ),
  ).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(
    page.locator("main form").getByText("Lía Ñ Nueva"),
  ).toBeVisible();
  const { rows } = await db.query(
    "SELECT erased_at FROM customers WHERE id = $1",
    [c.id],
  );
  expect(rows[0].erased_at).toBeNull();
});

test("the name typed and nothing sent: the download and «Cancelar» ask nothing", async ({
  page,
}) => {
  const t = await arrange.team("borrarcancela");
  const c = await customer(t);
  await signIn(page, t.owner.email);
  await page.goto(`${url(c.id)}/borrar`);
  await field(page).fill(NAME);
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("link", { name: "Descargar sus datos" }).click(),
  ]);
  expect(file.suggestedFilename()).toMatch(/\.zip$/);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("link", { name: "Cancelar" }).click();
  await expect(page).toHaveURL(new RegExp(`${url(c.id)}$`));
  await expect(
    page.getByRole("heading", { level: 1, name: NAME }),
  ).toBeVisible();
});

test("a customer erased in another tab: the open page says so, and a late «Sí, borrar» never fails", async ({
  page,
}) => {
  const t = await arrange.team("borrardos");
  const c = await customer(t);
  await signIn(page, t.owner.email);
  await page.goto(`${url(c.id)}/borrar`);
  await field(page).fill(NAME);
  await page.getByRole("button", { name: "Borrar para siempre" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await db.query("UPDATE customers SET erased_at = now() WHERE id = $1", [
    c.id,
  ]);
  await page.getByRole("button", { name: "Sí, borrar" }).click();
  await expect(
    toast(page, "status", "Los datos de ese cliente ya estaban borrados."),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { level: 1, name: "Cliente borrado" }),
  ).toBeVisible();
  await page.goto(`${url(c.id)}/borrar`);
  await expect(
    page.getByText("Los datos de este cliente ya se borraron"),
  ).toBeVisible();
});

test("fits at every width, a long name too, with a target of 44 px or more", async ({
  page,
}) => {
  const t = await arrange.team("borrarancho");
  const c = await customer(t);
  await db.query("UPDATE customers SET name = $2 WHERE id = $1", [
    c.id,
    `Transportes${"y".repeat(50)}${stamp()} S. A.`,
  ]);
  await signIn(page, t.owner.email);
  for (const width of [360, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    // Its name under the title of the other pages too.
    for (const at of ["editar", "vehiculos/nuevo"]) {
      await page.goto(`${url(c.id)}/${at}`);
      await expect(page.locator("main h1").first()).toBeVisible();
      expect(await fits(page), `${at} at ${width}`).toBe(true);
    }
    for (const path of [url(c.id), `${url(c.id)}/borrar`]) {
      await page.goto(path);
      const action = path.endsWith("borrar")
        ? page.getByRole("button", { name: "Borrar para siempre" })
        : page.getByRole("link", { name: "Borrar cliente" });
      await expect(action).toBeVisible();
      expect((await action.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      expect(await fits(page), `${path} at ${width}`).toBe(true);
      // Nothing of the form past its panel's edge.
      if (path.endsWith("borrar"))
        expect(
          await page.getByRole("link", { name: "Cancelar" }).evaluate((a) => {
            const panel = a.closest(".rounded-panel")!;
            const edge = panel.getBoundingClientRect();
            return [...panel.querySelectorAll("*")]
              .filter((el) => {
                const r = el.getBoundingClientRect();
                return (
                  r.width > 0 && (r.left < edge.left || r.right > edge.right)
                );
              })
              .map((el) => el.outerHTML.slice(0, 80));
          }),
          `past the panel's edge at ${width}`,
        ).toEqual([]);
    }
  }
});
