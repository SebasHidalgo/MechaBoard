import type {
  Browser,
  BrowserContext,
  Page,
  WebSocketRoute,
} from "@playwright/test";
import { brand } from "../../src/lib/brand";
import { signIn } from "../support/auth";
import { choose } from "../support/select";
import { shopDb, type Person, type Team } from "../support/team";
import { expect, test } from "../support/test";
import { hears, liveFetches, presence, slowToJoin } from "../support/live";
import { pastGuard } from "../support/past-guard";
import { holdPlaces } from "../support/places";
import { toast } from "../support/toasts";
import { ANSWERED, RECEIVED, TO_CUSTOMER } from "../support/received";
import { fisica, plateOf, stamp } from "../support/unique";
import { delivered } from "../support/delivered";

// Live updates (F2-F2; docs/realtime.md): two people, two browsers; what one saves reaches the other's open screen.
const { db, person, team, written, customer, vehicle: added } = shopDb();
test.afterAll(() => db.end());

const plate = () => plateOf("LV");
const shown = (p: string) => `${p.slice(0, 2)}-${p.slice(2)}`;

const vehicle = (t: Team, customerId: string, p = plate()) =>
  added(t, customerId, p);
// A draft that reached step 2, started by the receptionist.
async function draft(t: Team, vehicleId: string) {
  const id = await written(
    t.reception,
    "INSERT INTO receptions (shop_id, vehicle_id) VALUES ($1, $2) RETURNING id",
    [t.shopId, vehicleId],
  );
  await written(
    t.reception,
    "UPDATE receptions SET step = 2 WHERE id = $1 RETURNING id",
    [id],
  );
  return id;
}
const saved = (id: string) =>
  db
    .query("SELECT reported, updated_by FROM receptions WHERE id = $1", [id])
    .then((r) => r.rows[0]);

const PHONE = { width: 390, height: 844 };
// Each person in a context of their own, closed after the test, pass or fail.
const opened: BrowserContext[] = [];
test.afterEach(async () => {
  await Promise.all(opened.splice(0).map((c) => c.close()));
});
async function as(
  browser: Browser,
  who: Person,
  viewport = { width: 1440, height: 900 },
) {
  const context = await browser.newContext({ viewport });
  opened.push(context);
  const page = await context.newPage();
  await signIn(page, who.email);
  return page;
}

// Realtime's socket through the test: cut, kept out, and let back in, as a phone losing the shop's Wi-Fi.
async function cable(page: Page) {
  let open = true;
  const live: WebSocketRoute[] = [];
  await page.routeWebSocket(/\/realtime\/v1\/websocket/, (ws) => {
    if (!open) return ws.close({ code: 1006 });
    ws.connectToServer();
    live.push(ws);
  });
  return {
    cut: async () => {
      open = false;
      for (const ws of live.splice(0)) await ws.close({ code: 1006 });
    },
    mend: () => {
      open = true;
    },
  };
}

const inProgress = (page: Page) =>
  page.getByRole("region", { name: "En curso" });
const words = (page: Page) =>
  page.getByRole("textbox", { name: "Lo que dice el cliente" });
// A step's page once it runs (its shortcuts come with it): React puts a filled field's saved text back as it takes over.
const running = (page: Page) =>
  expect(page.getByRole("button", { name: "Revisión general" })).toBeEnabled();
const stepUrl = (id: string, n: number) =>
  `/app/recibir?recepcion=${id}&paso=${n}`;
const atStep = (id: string, n: number) =>
  new RegExp(`/app/recibir\\?recepcion=${id}&paso=${n}$`);

test("«En curso» and «¿Es este?» follow what another person starts, saves and discards", async ({
  browser,
}) => {
  const t = await team("encurso");
  const p = plate();
  await vehicle(t, await customer(t, "Marta Ñ Viva"), p);
  const owner = await as(browser, t.owner);
  const lucia = await as(browser, t.reception);

  await owner.goto(`/app/recibir?placa=${p}`);
  const match = owner.getByRole("region", { name: "¿Es este?" });
  await expect(match).toContainText("Marta Ñ Viva");
  await expect(
    owner.getByRole("button", { name: "Sí, es este" }),
  ).toBeVisible();
  // «En curso» is on Inicio (F2-F4): the owner has it open in another tab.
  const home = await owner.context().newPage();
  await home.goto("/app");
  await expect(inProgress(home)).toContainText("Ninguna.");

  for (const page of [owner, home]) await hears(page, ":receptions");

  // Lucía starts it: the owner's «En curso» gets the row, marked, and «¿Es este?» says it is open.
  await lucia.goto(`/app/recibir?placa=${p}`);
  await lucia.getByRole("button", { name: "Sí, es este" }).click();
  await expect(lucia).toHaveURL(/&paso=2$/);
  const row = inProgress(home)
    .getByRole("listitem")
    .filter({ hasText: shown(p) });
  await expect(row).toContainText("Sigue en: Cliente");
  await expect(row).toHaveAttribute("data-live-new", "");
  await expect(match).toContainText("Ya tiene una recepción en curso");
  await expect(owner.getByRole("button", { name: "Sí, es este" })).toHaveCount(
    0,
  );

  // A step saved moves nothing: the same row says where it goes on.
  await lucia.getByRole("button", { name: "Seguir", exact: true }).click();
  await expect(lucia).toHaveURL(/&paso=3$/);
  await expect(row).toContainText("Sigue en: Qué reporta el cliente");

  // A discarded draft leaves «En curso», and «¿Es este?» offers it again.
  await lucia.getByRole("button", { name: "Descartar recepción" }).click();
  await lucia
    .getByRole("dialog")
    .getByRole("button", { name: "Descartar", exact: true })
    .click();
  await expect(row).toHaveCount(0);
  await expect(inProgress(home)).toContainText("Ninguna.");
  await expect(
    owner.getByRole("button", { name: "Sí, es este" }),
  ).toBeVisible();
});

test("a customer's edit reaches their page, the list and their vehicle's page", async ({
  browser,
}) => {
  const t = await team("cliente");
  const marta = await customer(t, "Marta Ñ Antes");
  const car = await vehicle(t, marta);
  const owner = await as(browser, t.owner);
  const lucia = await as(browser, t.reception);

  await owner.goto(`/app/clientes/${marta}`);
  await expect(
    owner.getByRole("heading", { level: 1, name: "Marta Ñ Antes" }),
  ).toBeVisible();
  await hears(owner, ":customers");
  await lucia.goto(`/app/clientes/${marta}/editar`);
  await lucia
    .getByRole("textbox", { name: "Nombre completo" })
    .fill("Marta Ñ Después");
  await lucia.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(lucia).toHaveURL(new RegExp(`/app/clientes/${marta}$`));
  await expect(
    owner.getByRole("heading", { level: 1, name: "Marta Ñ Después" }),
  ).toBeVisible();

  // The vehicle's page names its owner as they are now.
  await owner.goto(`/app/vehiculos/${car}`);
  await expect(owner.getByRole("main")).toContainText("Marta Ñ Después");
  await hears(owner, ":customers");
  await written(
    t.reception,
    "UPDATE customers SET name = 'Marta Ñ Tercera' WHERE id = $1 RETURNING id",
    [marta],
  );
  await expect(owner.getByRole("main")).toContainText("Marta Ñ Tercera");

  // A new customer appears in the list, in its place, marked.
  await owner.goto("/app/clientes");
  await hears(owner, ":customers");
  const added = await customer(t, "Ana Ñ Nueva");
  const fresh = owner.locator(`li[data-live-key="${added}"]`);
  await expect(fresh).toContainText("Ana Ñ Nueva");
  await expect(fresh).toHaveAttribute("data-live-new", "");
});

test("a customer edited by someone else while their form is open: nothing changes under who types, and an untouched form takes it once the cursor leaves (F2-K)", async ({
  browser,
}) => {
  const t = await team("editar");
  const marta = await customer(t, "Marta Ñ Antes");
  const [first, second] = [fisica(), fisica()];
  const change = (name: string, id: string | null, passport?: string) =>
    written(
      t.owner,
      `UPDATE customers SET name = $2, email = $3, id_type = ${id ? "'cedula_fisica'" : "'passport'"}, id_number = $4 WHERE id = $1 RETURNING id`,
      [marta, name, `m${stamp()}@example.com`, id ?? passport],
    );
  await change("Marta Ñ Antes", first);
  const page = await as(browser, t.admin);
  await page.goto(`/app/clientes/${marta}/editar`);
  const read = () =>
    page
      .locator("main form")
      .first()
      .evaluate((f) => {
        const form = new FormData(f as HTMLFormElement);
        return ["name", "phone", "email", "idType", "idNumber", "notes"].map(
          (k) => form.get(k),
        );
      });
  const notes = page.getByRole("textbox", { name: "Notas" });
  await notes.fill("Prefiere la tarde");
  const typed = await read();
  expect(typed[3]).toBe("cedula_fisica");
  await hears(page, ":customers");
  await change("Marta Ñ Otra", null, "AB123456");
  // The page heard it: its heading is drawn from what is saved.
  await expect(page.locator("main")).toContainText("Marta Ñ Otra");
  expect(await read()).toEqual(typed);
  await expect(notes).toBeFocused();

  // Untouched, with the cursor in a field: the same until it leaves, then the whole form as saved.
  await page.goto("/app/clientes");
  await page.goto(`/app/clientes/${marta}/editar`);
  const phone = page.getByRole("textbox", { name: "Teléfono", exact: true });
  await phone.focus();
  const before = await read();
  expect(before[0]).toBe("Marta Ñ Otra");
  await hears(page, ":customers");
  await change("Marta Ñ Tercera", second);
  await expect(page.locator("main")).toContainText("Marta Ñ Tercera");
  expect(await read()).toEqual(before);
  await expect(phone).toBeFocused();
  await phone.blur();
  await expect
    .poll(read)
    .toEqual([
      "Marta Ñ Tercera",
      before[1],
      expect.stringMatching(/^m\d+@example\.com$/),
      "cedula_fisica",
      `${second[0]}-${second.slice(1, 5)}-${second.slice(5)}`,
      "",
    ]);
});

test("a draft brought back by a reload is typed too: someone else's save never takes it away (F2-K2)", async ({
  browser,
}) => {
  const t = await team("recarga");
  const marta = await customer(t, "Marta Ñ Antes");
  const page = await as(browser, t.admin);
  await page.goto(`/app/clientes/${marta}/editar`);
  const notes = page.getByRole("textbox", { name: "Notas" });
  await notes.fill("Prefiere la tarde");
  // Kept for the reload a moment after the last key.
  await expect
    .poll(() =>
      page.evaluate(() =>
        Object.keys(sessionStorage).some((k) => k.includes("borrador")),
      ),
    )
    .toBe(true);
  await page.reload();
  await expect(notes).toHaveValue("Prefiere la tarde");
  await hears(page, ":customers");
  await written(
    t.owner,
    "UPDATE customers SET notes = 'Paga por SINPE' WHERE id = $1 RETURNING id",
    [marta],
  );
  await expect(
    page.getByText(
      `${t.owner.name} guardó este cliente mientras usted escribía`,
    ),
  ).toBeVisible();
  await expect(notes).toHaveValue("Prefiere la tarde");
});

test("«Nuevo vehículo»: a second tap on a save whose answer was lost is the same send, a live update in between (F2-K)", async ({
  browser,
}) => {
  const t = await team("ficha");
  const marta = await customer(t, "Marta Ñ Ficha");
  const page = await as(browser, t.reception);
  const here = `/app/clientes/${marta}/vehiculos/nuevo`;
  await page.goto(here);
  // The save reaches the server; its answer never comes back.
  let lost = 0;
  await page.route(`**${here}`, async (route) => {
    const r = route.request();
    if (lost || r.method() !== "POST" || !r.postData()?.includes("formToken"))
      return route.fallback();
    lost++;
    await route.fetch({ maxRedirects: 0 });
    await route.abort();
  });
  await page.getByRole("textbox", { name: "Placa", exact: true }).fill(plate());
  await choose(page, "Tipo de vehículo", "Pickup");
  const send = page.getByRole("button", { name: "Guardar vehículo" });
  await send.click();
  await expect(toast(page, "alert", /conexión/)).toBeVisible();
  expect(lost).toBe(1);
  await hears(page, ":customers");
  await written(
    t.owner,
    "UPDATE customers SET name = 'Marta Ñ Cambiada' WHERE id = $1 RETURNING id",
    [marta],
  );
  await expect(page.locator("main")).toContainText("De Marta Ñ Cambiada");
  await send.click();
  const { rows } = await db.query<{ id: string }>(
    "SELECT id FROM vehicles WHERE customer_id = $1",
    [marta],
  );
  expect(rows).toHaveLength(1);
  await expect(page).toHaveURL(new RegExp(`/app/vehiculos/${rows[0].id}`));
});

test("two people on one reception, on phones: who else is there, a step updated live, and typing never replaced", async ({
  browser,
}) => {
  const t = await team("juntos");
  const id = await draft(t, await vehicle(t, await customer(t, "Beto Ñ")));
  const owner = await as(browser, t.owner, PHONE);
  const lucia = await as(browser, t.reception, PHONE);
  await owner.goto(stepUrl(id, 3));
  // Hydrated: the words' own room, and the channel that hears the other person.
  await expect(owner.getByText("Descartar recepción")).toBeVisible();
  await hears(owner, `:reception:${id}`);
  const moved = await holdPlaces(owner);
  await lucia.goto(stepUrl(id, 3));
  await hears(lucia, `:reception:${id}`);

  // Presence: each sees the other, and on which step; its coming moves nothing (DANOS3).
  await expect(presence(owner)).toHaveText(
    `${t.reception.name} también está en esta recepción, en el paso 3, Qué reporta el cliente.`,
  );
  await expect(presence(lucia)).toHaveText(
    `${t.owner.name} también está en esta recepción, en el paso 3, Qué reporta el cliente.`,
  );
  expect(await moved()).toEqual([]);

  // Nothing unsaved on the owner's side: the step updates quietly, and says who.
  await words(lucia).fill("Ruido en el motor.");
  await lucia.getByRole("button", { name: "Seguir", exact: true }).click();
  await expect(lucia).toHaveURL(/&paso=4$/);
  await expect(words(owner)).toHaveValue("Ruido en el motor.");
  await expect(
    owner.getByText(`${t.reception.name} actualizó este paso.`),
  ).toBeVisible();
  await expect(presence(owner)).toContainText(
    "en el paso 4, Kilometraje y combustible",
    { timeout: 15_000 },
  );

  // A third person: the first name and how many more, whole on a phone; each one's step is read out.
  const admin = await as(browser, t.admin, PHONE);
  await admin.goto(stepUrl(id, 3));
  await hears(admin, `:reception:${id}`);
  await expect(presence(owner)).toContainText("y 1 más", { timeout: 15_000 });
  await expect(presence(owner)).toContainText(
    `${t.admin.name} (en el paso 3, Qué reporta el cliente)`,
  );
  await expect(presence(owner).getByText("y 1 más")).toBeInViewport({
    ratio: 1,
  });
  await admin.close();
  await expect(presence(owner)).not.toContainText("más", { timeout: 15_000 });

  // The owner is typing: another save replaces nothing, and a notice offers the changes.
  await words(owner).press("End");
  await words(owner).pressSequentially(" Y frena mal.");
  await lucia.goto(stepUrl(id, 3));
  await running(lucia);
  await words(lucia).fill("Cambio de aceite.");
  await lucia.getByRole("button", { name: "Seguir", exact: true }).click();
  await expect(lucia).toHaveURL(/&paso=4$/);
  await expect(
    owner.getByText(
      `${t.reception.name} guardó este paso mientras usted escribía`,
    ),
  ).toBeVisible();
  await expect(words(owner)).toHaveValue("Ruido en el motor. Y frena mal.");

  // «Ver cambios»: field by field; «Usar lo de …» takes theirs.
  await owner.getByRole("button", { name: "Ver cambios" }).click();
  const dialog = owner.getByRole("dialog");
  await expect(dialog).toContainText("Lo que dice el cliente");
  await expect(dialog).toContainText("Cambio de aceite.");
  await expect(dialog).toContainText("Ruido en el motor. Y frena mal.");
  await dialog
    .getByRole("button", { name: `Usar lo de ${t.reception.name}` })
    .click();
  await expect(dialog).toBeHidden();
  await expect(words(owner)).toHaveValue("Cambio de aceite.");
  await expect(owner).toHaveURL(atStep(id, 3));

  // The cursor in a field, nothing typed: nothing moves under it and no notice; it follows once the cursor leaves.
  await words(owner).focus();
  // The live fetch is an action posted to the page (docs/realtime.md); the owner posts nothing else meanwhile.
  const heard = owner.waitForResponse(
    (r) =>
      r.request().method() === "POST" &&
      !!r.request().headers()["next-action"] &&
      `${new URL(r.url()).pathname}${new URL(r.url()).search}` ===
        stepUrl(id, 3),
  );
  await lucia.goto(stepUrl(id, 3));
  await running(lucia);
  await words(lucia).fill("Pastillas gastadas.");
  await lucia.getByRole("button", { name: "Seguir", exact: true }).click();
  await expect(lucia).toHaveURL(/&paso=4$/);
  await heard;
  // Its answer heard, the page draws it right after.
  await owner.waitForTimeout(500);
  await expect(words(owner)).toHaveValue("Cambio de aceite.");
  await expect(words(owner)).toBeFocused();
  await expect(owner.getByRole("button", { name: "Ver cambios" })).toBeHidden();
  await owner
    .getByRole("heading", { level: 2, name: "Qué reporta el cliente" })
    .click();
  await expect(words(owner)).toHaveValue("Pastillas gastadas.");
  await expect(
    owner.getByText(`${t.reception.name} actualizó este paso.`),
  ).toBeVisible();
});

test("a reception discarded or received while someone types: what they typed stays to copy, and «Empezar otra con esto» starts again with it", async ({
  browser,
}) => {
  const t = await team("idas");
  const car = await vehicle(t, await customer(t, "Rita Ñ Ida"));
  const first = await draft(t, car);
  const owner = await as(browser, t.owner);
  const lucia = await as(browser, t.reception);

  // Discarded under Lucía's typing: the page stays, says why, and keeps the text, read-only.
  await slowToJoin(lucia);
  await lucia.goto(stepUrl(first, 3));
  await running(lucia);
  await words(lucia).fill("Chilla al frenar en bajada.");
  await hears(lucia, `:reception:${first}`);
  await owner.goto(stepUrl(first, 3));
  await owner.getByRole("button", { name: "Descartar recepción" }).click();
  await owner
    .getByRole("dialog")
    .getByRole("button", { name: "Descartar", exact: true })
    .click();
  await expect(owner).toHaveURL(/\/app\/recibir$/);
  await expect(
    lucia.getByRole("heading", { level: 1, name: "Esta recepción ya no está" }),
  ).toBeVisible();
  await expect(lucia).toHaveURL(atStep(first, 3));
  await expect(lucia.locator("[data-notice]")).toContainText(
    "La descartaron mientras usted escribía",
  );
  const kept = lucia.getByRole("textbox", { name: "Lo que dice el cliente" });
  await expect(kept).toHaveValue("Chilla al frenar en bajada.");
  await expect(kept).not.toBeEditable();

  // «Empezar otra con esto»: a new draft, on the same step, the text in its field and not saved until «Seguir».
  await lucia
    .getByRole("button", { name: "Empezar otra con esto", exact: true })
    .click();
  // The gone page has the old draft's address: wait for another.
  await expect(lucia).toHaveURL(
    (url) =>
      url.pathname === "/app/recibir" &&
      url.searchParams.get("paso") === "3" &&
      /^[0-9a-f-]{36}$/.test(url.searchParams.get("recepcion") ?? "") &&
      url.searchParams.get("recepcion") !== first,
  );
  const second = new URL(lucia.url()).searchParams.get("recepcion")!;
  await expect(words(lucia)).toHaveValue("Chilla al frenar en bajada.");
  expect(await saved(second)).toMatchObject({ reported: null });
  await lucia.getByRole("button", { name: "Seguir", exact: true }).click();
  await expect(lucia).toHaveURL(/&paso=4$/);
  expect(await saved(second)).toMatchObject({
    reported: "Chilla al frenar en bajada.",
  });

  // Received under her typing: the text stays to copy, and nothing starts again.
  await lucia.goto(stepUrl(second, 3));
  await running(lucia);
  await words(lucia).fill("Ahora también vibra.");
  await hears(lucia, `:reception:${second}`);
  await written(
    t.owner,
    `UPDATE receptions SET ${TO_CUSTOMER}, ${ANSWERED} WHERE id = $1 RETURNING id`,
    [second],
  );
  await written(
    t.owner,
    `UPDATE receptions SET damages = coalesce(damages, '[]'), ${RECEIVED} WHERE id = $1 RETURNING id`,
    [second],
  );
  await expect(
    lucia.getByRole("heading", {
      level: 1,
      name: "Esta recepción ya se recibió",
    }),
  ).toBeVisible();
  await expect(
    lucia.getByRole("textbox", { name: "Lo que dice el cliente" }),
  ).toHaveValue("Ahora también vibra.");
  await expect(
    lucia.getByRole("button", { name: "Empezar otra con esto" }),
  ).toHaveCount(0);

  // Nothing typed: Recibir says it is gone, as before.
  const third = await draft(t, car);
  await lucia.goto(stepUrl(third, 3));
  await running(lucia);
  await hears(lucia, `:reception:${third}`);
  await written(t.owner, "DELETE FROM receptions WHERE id = $1 RETURNING id", [
    third,
  ]);
  // The address carries the notice until it shows.
  await expect(lucia).toHaveURL(/\/app\/recibir(\?aviso=recepcion-no-esta)?$/);
  await expect(
    toast(lucia, "alert", /^Esa recepción ya no está/),
  ).toBeVisible();
});

test("a draft gone before its page joins: the refused join fetches the page, and Recibir says it is gone", async ({
  browser,
}) => {
  const t = await team("negada");
  const id = await draft(t, await vehicle(t, await customer(t, "Nora Ñ")));
  const lucia = await as(browser, t.reception);
  // The page's join for the draft waits until the draft is gone: Realtime refuses it.
  let release = () => {};
  const held = new Promise<void>((go) => (release = go));
  let joining = false;
  await lucia.routeWebSocket(/\/realtime\/v1\/websocket/, (ws) => {
    const server = ws.connectToServer();
    ws.onMessage(async (m) => {
      if (
        String(m).includes(`:reception:${id}`) &&
        String(m).includes("phx_join")
      ) {
        joining = true;
        await held;
      }
      server.send(m);
    });
  });
  await lucia.goto(stepUrl(id, 3));
  await expect.poll(() => joining).toBe(true);
  await written(t.owner, "DELETE FROM receptions WHERE id = $1 RETURNING id", [
    id,
  ]);
  release();
  await expect(lucia).toHaveURL(/\/app\/recibir(\?aviso=recepcion-no-esta)?$/, {
    timeout: 15_000,
  });
  await expect(
    toast(lucia, "alert", /^Esa recepción ya no está/),
  ).toBeVisible();
});

test("both save at once, on phones: the dialog, «Guardar lo mío» with its line in the history, then «Usar lo de …»", async ({
  browser,
}) => {
  const t = await team("choque");
  const car = await vehicle(t, await customer(t, "Carla Ñ"));
  const id = await draft(t, car);
  const owner = await as(browser, t.owner, PHONE);
  // The owner's screen hears nothing: the save itself meets the other one.
  await (await cable(owner)).cut();
  const lucia = await as(browser, t.reception, PHONE);
  await owner.goto(stepUrl(id, 3));
  await lucia.goto(stepUrl(id, 3));

  await words(lucia).fill("Lo de Lucía.");
  await lucia.getByRole("button", { name: "Seguir", exact: true }).click();
  await expect(lucia).toHaveURL(/&paso=4$/);
  await words(owner).fill("Lo de la dueña.");
  await owner.getByRole("button", { name: "Seguir", exact: true }).click();
  const dialog = owner.getByRole("dialog");
  await expect(dialog).toContainText(
    `${t.reception.name} guardó este paso mientras usted escribía`,
  );
  await expect(dialog).toContainText("Lo de Lucía.");
  await expect(dialog).toContainText("Lo de la dueña.");
  await dialog.getByRole("button", { name: "Guardar lo mío" }).click();
  await expect(toast(owner, "status", "Se guardó lo suyo.")).toBeVisible();
  await expect(owner).toHaveURL(atStep(id, 3));
  await expect(words(owner)).toHaveValue("Lo de la dueña.");
  expect(await saved(id)).toEqual({
    reported: "Lo de la dueña.",
    updated_by: t.owner.id,
  });
  const { rows } = await db.query(
    "SELECT actor_id, detail FROM membership_events WHERE vehicle_id = $1 AND action = 'reception.replaced'",
    [car],
  );
  expect(rows).toEqual([{ actor_id: t.owner.id, detail: "reported" }]);

  // The other way: their version kept, the step stays.
  await lucia.goto(stepUrl(id, 3));
  await running(lucia);
  await words(lucia).fill("Otra vez lo de Lucía.");
  await lucia.getByRole("button", { name: "Seguir", exact: true }).click();
  await expect(lucia).toHaveURL(/&paso=4$/);
  await words(owner).fill("Otra vez lo de la dueña.");
  await owner.getByRole("button", { name: "Seguir", exact: true }).click();
  await dialog
    .getByRole("button", { name: `Usar lo de ${t.reception.name}` })
    .click();
  await expect(dialog).toBeHidden();
  await expect(words(owner)).toHaveValue("Otra vez lo de Lucía.");
  await expect(owner).toHaveURL(atStep(id, 3));
  expect((await saved(id)).reported).toBe("Otra vez lo de Lucía.");
});

test("a change made while the connection was down appears once it is back", async ({
  browser,
}) => {
  const t = await team("vuelve");
  const marta = await customer(t, "Marta Ñ Sin Red");
  const owner = await as(browser, t.owner);
  const wire = await cable(owner);
  await owner.goto(`/app/clientes/${marta}`);
  await expect(
    owner.getByRole("heading", { level: 1, name: "Marta Ñ Sin Red" }),
  ).toBeVisible();
  await hears(owner, ":customers");
  // The connection is up: an edit arrives live.
  await written(
    t.reception,
    "UPDATE customers SET name = 'Marta Ñ En Red' WHERE id = $1 RETURNING id",
    [marta],
  );
  await expect(
    owner.getByRole("heading", { level: 1, name: "Marta Ñ En Red" }),
  ).toBeVisible();
  await wire.cut();
  await written(
    t.reception,
    "UPDATE customers SET name = 'Marta Ñ De Vuelta' WHERE id = $1 RETURNING id",
    [marta],
  );
  await owner.waitForTimeout(3_000);
  await expect(
    owner.getByRole("heading", { level: 1, name: "Marta Ñ En Red" }),
  ).toBeVisible();
  wire.mend();
  await expect(
    owner.getByRole("heading", { level: 1, name: "Marta Ñ De Vuelta" }),
  ).toBeVisible({ timeout: 30_000 });
});

test("a role changed, then a removal, reach the person's open screen and the team's", async ({
  browser,
}) => {
  const t = await team("rol");
  const owner = await as(browser, t.owner);
  const admin = await as(browser, t.admin);
  const lucia = await as(browser, t.reception);
  await lucia.goto("/app/recibir");
  await expect(
    lucia.getByRole("heading", { level: 1, name: "Recibir un vehículo" }),
  ).toBeVisible();
  await admin.goto("/app/ajustes/equipo");
  const seen = admin
    .getByRole("list", { name: "Personas" })
    .getByRole("listitem")
    .filter({ hasText: t.reception.name });
  await expect(seen).toContainText("Recepción");

  await owner.goto("/app/ajustes/equipo");
  const row = owner
    .getByRole("list", { name: "Personas" })
    .getByRole("listitem")
    .filter({ hasText: t.reception.name });
  await hears(lucia, `person:${t.reception.id}`);
  await hears(admin, ":team");
  await choose(row, `Rol de ${t.reception.name}`, "Mecánico");
  await owner
    .getByRole("dialog")
    .getByRole("button", { name: "Sí, cambiar" })
    .click();

  // Lucía's open page follows: Recibir is no longer hers; the admin's Equipo shows it too.
  await expect(
    toast(lucia, "status", "Su rol en este taller cambió a Mecánico."),
  ).toBeVisible();
  await expect(lucia.getByText(/^Recibir es para /)).toBeVisible();
  await expect(seen).toContainText("Mecánico");

  // Removed: her screen leaves the shop at once.
  await row.getByRole("button", { name: /^Quitar/ }).click();
  await owner
    .getByRole("dialog")
    .getByRole("button", { name: "Sí, quitar" })
    .click();
  await expect(
    lucia.getByRole("heading", { name: "Usted no tiene un taller" }),
  ).toBeVisible();
  await expect(seen).toHaveCount(0);
});

// Safari drops what a page is fetching once the person leaves it; a dropped live fetch must never bring them back.
test("leaving while a live update is fetched: another address, then signing out, both land", async ({
  browser,
}) => {
  const t = await team("salida");
  const owner = await as(browser, t.owner);
  const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
  // Every fetch of Clientes again waits, so the person leaves while one is under way.
  let underWay = () => {};
  const fetching = () => new Promise<void>((done) => (underWay = done));
  await owner.route(/\/app\/clientes(\?_rsc=[^&]*)?$/, async (route) => {
    const h = route.request().headers();
    const prefetch =
      h["next-router-prefetch"] || h["next-router-segment-prefetch"];
    if (h["next-action"] || (h.rsc && !prefetch)) {
      underWay();
      await wait(5_000);
    }
    await route.continue().catch(() => {});
  });
  // Where the person goes answers slowly: Safari has dropped that fetch while they are still on their way.
  await owner.route(/\/(app\/perfil|auth\/salir)$/, async (route) => {
    await wait(1_500);
    await route.continue().catch(() => {});
  });

  await owner.goto("/app/clientes");
  await hears(owner, ":customers");
  let started = fetching();
  await customer(t, "Ana Ñ Salida");
  await started;
  // As a typed address goes, at once: `goto` waits for the page's own requests (tests/support/leaving.ts).
  await owner.evaluate((to) => location.assign(to), "/app/perfil");
  await expect(owner).toHaveURL(/\/app\/perfil$/);
  await expect(
    owner.getByRole("heading", { level: 1, name: "Mi perfil" }),
  ).toBeVisible();

  await owner.goto("/app/clientes");
  await hears(owner, ":customers");
  started = fetching();
  await customer(t, "Beto Ñ Salida");
  await started;
  await owner.getByLabel(/Su cuenta/).click();
  await owner.getByRole("button", { name: "Cerrar sesión" }).click();
  await expect(owner).toHaveURL(/\/entrar/);
});

// A deploy while the page is open: the server no longer knows its live fetch, as in tests/auth-e2e/stale-version.spec.ts.
test("after a deploy, a live update asks for a reload once, and fetches nothing more", async ({
  browser,
}) => {
  const t = await team("version");
  const owner = await as(browser, t.owner);
  await owner.goto("/app/clientes");
  await expect(
    owner.getByRole("heading", { level: 1, name: "Clientes" }),
  ).toBeVisible();
  await hears(owner, ":customers");
  let posted = 0;
  await owner.route("**/*", (route) => {
    const r = route.request();
    if (r.method() !== "POST" || !r.headers()["next-action"])
      return route.continue();
    posted += 1;
    return route.fulfill({
      status: 404,
      headers: { "x-nextjs-action-not-found": "1" },
      contentType: "text/plain",
      body: "Server action not found.",
    });
  });
  await customer(t, "Ana Ñ Versión");
  const warning = toast(
    owner,
    "alert",
    `Hay una versión nueva de ${brand.name}. Recargue la página para seguir.`,
  );
  await expect(warning).toBeVisible();
  await expect(warning.getByRole("button", { name: "Recargar" })).toBeVisible();
  await customer(t, "Beto Ñ Versión");
  await owner.waitForTimeout(3_000);
  expect(posted).toBe(1);
});

// The person's own way through the app never waits for a live fetch under way.
test("a link followed while a live update is fetched opens at once", async ({
  browser,
}) => {
  const t = await team("enlace");
  const owner = await as(browser, t.owner);
  let underWay = () => {};
  const started = new Promise<void>((done) => (underWay = done));
  await owner.route(/\/app\/clientes$/, async (route) => {
    if (route.request().headers()["next-action"]) {
      underWay();
      await new Promise((done) => setTimeout(done, 8_000));
    }
    await route.continue().catch(() => {});
  });
  await owner.goto("/app/clientes");
  await expect(
    owner.getByRole("heading", { level: 1, name: "Clientes" }),
  ).toBeVisible();
  await hears(owner, ":customers");
  await customer(t, "Ana Ñ Enlace");
  await started;
  await owner.getByRole("link", { name: "Ajustes" }).first().click();
  await expect(
    owner.getByRole("heading", { level: 1, name: "Ajustes" }),
  ).toBeVisible({ timeout: 4_000 });
});

// A confirmation open on Equipo: the page under it waits, and its action sends the role it was opened with (docs/realtime.md, rule 6).
test("a confirmation open while the team changes: the page waits for it, and the role sent is the one read", async ({
  browser,
}) => {
  const t = await team("espera");
  const owner = await as(browser, t.owner);
  const watcher = await owner.context().newPage();
  // By their mark, not their role: behind an open dialog the page is inert, out of the accessibility tree.
  const people = (page: Page) => page.locator("li[data-live-key]");
  const role = (to: string, who: Person) =>
    written(
      t.owner,
      "UPDATE memberships SET role = $3 WHERE shop_id = $1 AND profile_id = $2 RETURNING id",
      [t.shopId, who.id, to],
    );
  await watcher.goto("/app/ajustes/equipo");
  await owner.goto("/app/ajustes/equipo");
  const lucia = people(owner).filter({ hasText: t.reception.name });
  const admin = people(owner).filter({ hasText: t.admin.name });
  await expect(lucia).toContainText("Recepción");
  for (const page of [owner, watcher]) await hears(page, ":team");

  // Held while «Quitar» is open: another page shows the change, this one once it closes.
  await admin
    .getByRole("button", { name: `Quitar a ${t.admin.name} del taller` })
    .click();
  const sheet = owner.getByRole("dialog");
  await expect(sheet).toContainText("Sale del taller");
  await role("mechanic", t.reception);
  await expect(
    people(watcher).filter({ hasText: t.reception.name }),
  ).toContainText("Mecánic");
  await owner.waitForTimeout(2_000);
  await expect(lucia).toContainText("Recepción");
  await sheet.getByRole("button", { name: "Cancelar" }).click();
  await expect(lucia).toContainText("Mecánic");

  // A fetch already under way lands under an open dialog: its words and the role it sends stay as read.
  let underWay = () => {};
  const started = new Promise<void>((done) => (underWay = done));
  let held = false;
  await owner.route(/\/app\/ajustes\/equipo$/, async (route) => {
    if (!held && route.request().headers()["next-action"]) {
      held = true;
      underWay();
      await new Promise((done) => setTimeout(done, 3_000));
    }
    await route.continue().catch(() => {});
  });
  const landed = owner.waitForResponse(
    (r) =>
      !!r.request().headers()["next-action"] &&
      new URL(r.url()).pathname === "/app/ajustes/equipo",
  );
  await role("reception", t.reception);
  await started;
  await choose(admin, `Rol de ${t.admin.name}`, "Recepción");
  await expect(sheet).toContainText(/pasa de Administrador.? a Recepción/);
  await role("mechanic", t.admin);
  await landed;
  // Drawn by now: the row's role is the new one; the dialog still says what was read.
  await owner.waitForTimeout(1_000);
  await expect(sheet).toContainText(/pasa de Administrador.? a Recepción/);
  await sheet.getByRole("button", { name: "Sí, cambiar" }).click();
  await expect(
    toast(
      owner,
      "status",
      /ahora es Mecánic.*: cambió mientras usted tenía esto abierto\./,
      "info",
    ),
  ).toBeVisible();
  const { rows } = await db.query(
    "SELECT role FROM memberships WHERE shop_id = $1 AND profile_id = $2",
    [t.shopId, t.admin.id],
  );
  expect(rows).toEqual([{ role: "mechanic" }]);
});

// A draft past its last step before receiving (F2-H): the customer's step, then each required one (R8, F2-H3).
async function atReceiving(t: Team, vehicleId: string) {
  const id = await draft(t, vehicleId);
  await written(
    t.reception,
    "UPDATE receptions SET reported = 'Ruido al frenar.', odometer_unreadable = true, fuel = 2, damages = '[]', belongings = '[]', photos_none_reason = 'Sin cámara en esta prueba.', step = 7 WHERE id = $1 RETURNING id",
    [id],
  );
  return id;
}
const recibir = (page: Page) =>
  page
    .getByRole("navigation", { name: "Secciones" })
    .getByRole("link", { name: /^Recibir/ });
// The box by its role; ticked by its words, as a person taps it: the native box only holds the value.
const agreedBox = (page: Page) =>
  page.getByRole("checkbox", { name: "El cliente revisó y está de acuerdo" });
const tick = (page: Page) =>
  page
    .getByText("El cliente revisó y está de acuerdo", { exact: true })
    .click();

test("two people on step 8: who else is there; one receives, the other lands on what was received; «En curso» and its count follow (F2-H, F2-J3)", async ({
  browser,
}) => {
  const t = await team("entrega");
  const p = plate();
  const id = await atReceiving(
    t,
    await vehicle(t, await customer(t, "Rita Ñ Entrega"), p),
  );
  const owner = await as(browser, t.owner);
  await owner.goto("/app");
  await expect(inProgress(owner)).toContainText(shown(p));
  await expect(recibir(owner)).toHaveAccessibleName("Recibir, 1 en curso");
  await hears(owner, ":receptions");
  const lucia = await as(browser, t.reception, PHONE);
  const admin = await as(browser, t.admin, PHONE);
  await lucia.goto(stepUrl(id, 8));
  await admin.goto(stepUrl(id, 8));
  for (const page of [lucia, admin]) await hears(page, `:reception:${id}`);
  await expect(presence(admin)).toHaveText(
    "Lucía entrega también está en esta recepción, en el paso 8, Revisión y aceptación.",
  );

  // The admin types a name; Lucía receives first. No date to keep (F2-J3): the admin lands on what was received.
  await admin
    .getByRole("textbox", { name: "Nombre de quien acepta" })
    .fill("Ana Ñ Admin");
  await tick(lucia);
  await lucia.getByRole("button", { name: "Recibir" }).click();
  await expect(lucia).toHaveURL(new RegExp(`/app/recepciones/${id}`));

  await expect(admin).toHaveURL(new RegExp(`/app/recepciones/${id}$`));
  await expect(
    toast(admin, "status", "Esa recepción ya se recibió: así quedó.", "info"),
  ).toBeVisible();
  await expect(
    admin.getByText("Se la informamos después del diagnóstico."),
  ).toBeVisible();

  // Inicio, open all along: «En curso» empties, and «Recibir» counts none.
  await expect(inProgress(owner)).toContainText("Ninguna.");
  await expect(recibir(owner)).toHaveAccessibleName("Recibir");
});

test("a step saved while step 8 is open takes the box off and says why; a page that did not hear it is refused at the box (F2-H)", async ({
  browser,
}) => {
  const t = await team("revisar");
  const id = await atReceiving(
    t,
    await vehicle(t, await customer(t, "Rita Ñ Revisa")),
  );
  const lucia = await as(browser, t.reception, PHONE);
  await lucia.goto(stepUrl(id, 8));
  await tick(lucia);
  await expect(agreedBox(lucia)).toBeChecked();
  for (const topic of [`:reception:${id}`, ":customers"])
    await hears(lucia, topic);

  // Heard live: what is recorded now shows, and the box waits for the customer to review it.
  await written(
    t.admin,
    "UPDATE receptions SET reported = 'Frenos.' WHERE id = $1 RETURNING id",
    [id],
  );
  await expect(
    lucia.getByRole("definition").filter({ hasText: "Frenos." }),
  ).toHaveCount(1);
  await expect(agreedBox(lucia)).not.toBeChecked();
  await expect(agreedBox(lucia)).toHaveAccessibleDescription(
    /^Cambiaron lo anotado mientras usted lo tenía abierto: revíselo con el cliente y marque de nuevo\./,
  );

  // The vehicle edited elsewhere is heard too: what step 8 shows of it changed, so the box goes again.
  await tick(lucia);
  await expect(agreedBox(lucia)).toBeChecked();
  await written(
    t.admin,
    "UPDATE vehicles SET year = 2001 WHERE id = (SELECT vehicle_id FROM receptions WHERE id = $1) RETURNING id",
    [id],
  );
  await expect(
    lucia.getByRole("definition").filter({ hasText: "2001" }),
  ).toHaveCount(1);
  await expect(agreedBox(lucia)).not.toBeChecked();
  // Its own words: the vehicle's data, not «lo anotado» (F2-H2).
  await expect(agreedBox(lucia)).toHaveAccessibleDescription(
    /^Cambiaron los datos del vehículo mientras usted lo tenía abierto/,
  );

  // Not heard (the connection down): «Recibir» is refused at the box, and the page shows what changed.
  const wire = await cable(lucia);
  await lucia.reload();
  await tick(lucia);
  await wire.cut();
  await written(
    t.admin,
    "UPDATE receptions SET reported = 'Frenos. Ruido.' WHERE id = $1 RETURNING id",
    [id],
  );
  await lucia.getByRole("button", { name: "Recibir" }).click();
  await expect(agreedBox(lucia)).toHaveAccessibleDescription(
    /^Cambiaron lo anotado mientras usted lo tenía abierto/,
  );
  await expect(agreedBox(lucia)).not.toBeChecked();
  await expect(
    lucia.getByRole("definition").filter({ hasText: "Frenos. Ruido." }),
  ).toHaveCount(1);
  expect(
    (await db.query("SELECT status FROM receptions WHERE id = $1", [id]))
      .rows[0].status,
  ).toBe("draft");

  // Reviewed, ticked again: received.
  wire.mend();
  await tick(lucia);
  await lucia.getByRole("button", { name: "Recibir" }).click();
  await expect(lucia).toHaveURL(new RegExp(`/app/recepciones/${id}`));
});

test("a «Seguir» refused for an earlier step: its message goes once someone else answers that step (DANOS4)", async ({
  browser,
}) => {
  const t = await team("responde");
  const id = await atReceiving(
    t,
    await vehicle(t, await customer(t, "Rita Ñ Responde")),
  );
  // Left without its answer, as a move leaves it.
  await pastGuard(db, "receptions", ["receptions_guard"], (c) =>
    c.query("UPDATE receptions SET reported = NULL WHERE id = $1", [id]),
  );
  const lucia = await as(browser, t.reception, PHONE);
  await lucia.goto(stepUrl(id, 4));
  await hears(lucia, `:reception:${id}`);
  await lucia.getByRole("button", { name: "Seguir", exact: true }).click();
  const message = toast(
    lucia,
    "alert",
    "Primero anote lo que reporta el cliente, en el paso 3.",
  );
  await expect(message).toBeVisible();
  // Its vehicle edited, and the page drawn again: still to do, so it stays.
  await hears(lucia, ":customers");
  const token = lucia.locator('#paso-actual input[name="formToken"]');
  const before = await token.inputValue();
  await written(
    t.admin,
    "UPDATE vehicles SET year = 2001 WHERE id = (SELECT vehicle_id FROM receptions WHERE id = $1) RETURNING id",
    [id],
  );
  await expect(token).not.toHaveValue(before);
  await expect(message).toBeVisible();
  await written(
    t.admin,
    "UPDATE receptions SET reported = 'Frenos.' WHERE id = $1 RETURNING id",
    [id],
  );
  await expect(message).toHaveCount(0);
  await expect(lucia).toHaveURL(atStep(id, 4));
});

test("a received reception's page: a mechanic reads it without contacts, and it follows its customer's erasure (F2-H)", async ({
  browser,
}) => {
  const t = await team("recibida");
  const rita = await customer(t, "Rita Ñ Recibida");
  const id = await atReceiving(t, await vehicle(t, rita));
  await written(
    t.reception,
    `UPDATE receptions SET brought_by_name = 'Beto Ñ Trae', brought_by_phone = '+50688881234', ${RECEIVED} WHERE id = $1 RETURNING id`,
    [id],
  );
  const mechanic = await person("recibida-m", "Mario recibida");
  await db.query(
    "INSERT INTO memberships (shop_id, profile_id, role) VALUES ($1, $2, 'mechanic')",
    [t.shopId, mechanic.id],
  );
  const owner = await as(browser, t.owner);
  const mario = await as(browser, mechanic);

  // R12: a mechanic sees the reception, never a phone.
  await mario.goto(`/app/recepciones/${id}`);
  await expect(
    mario.getByRole("heading", { level: 1, name: /^Recepción R-\d{4}$/ }),
  ).toBeVisible();
  await expect(mario.getByText(/Lo trae Beto Ñ Trae$/)).toBeVisible();
  await expect(mario.getByText("8888-1234")).toHaveCount(0);

  // Its topics heard, never refused: past the replay of what came before (liveSince: 2 s), nothing fetched while nothing changes.
  await owner.waitForTimeout(2_500);
  const fetched = liveFetches(owner);
  await owner.goto(`/app/recepciones/${id}`);
  await expect(
    owner.getByRole("link", { name: "Rita Ñ Recibida" }),
  ).toBeVisible();
  await expect(owner.getByText("8888-1234")).toBeVisible();
  await owner.waitForTimeout(5_000);
  expect(fetched()).toBe(0);

  await hears(owner, ":customers");
  // Erased elsewhere: the open page loses the name without a reload.
  await delivered({ customer: rita });
  await written(
    t.owner,
    "UPDATE customers SET erased_at = now() WHERE id = $1 RETURNING id",
    [rita],
  );
  await expect(
    owner
      .getByRole("region", { name: "Entrega" })
      .getByRole("definition")
      .filter({ hasText: /^Cliente borrado$/ }),
  ).toHaveCount(1);
  expect(fetched()).toBeGreaterThan(0);
  await expect(
    owner.getByRole("link", { name: "Rita Ñ Recibida" }),
  ).toHaveCount(0);
});

test("a received reception's open page shows a correction, then a voiding, without a reload (F2-H2)", async ({
  browser,
}) => {
  const t = await team("corregida");
  const tere = await customer(t, "Tere Ñ Corregida");
  const id = await atReceiving(t, await vehicle(t, tere));
  await written(
    t.reception,
    `UPDATE receptions SET reported = 'Chilla al frenar.', ${RECEIVED} WHERE id = $1 RETURNING id`,
    [id],
  );
  const admin = await as(browser, t.admin);
  await admin.goto(`/app/recepciones/${id}`);
  await expect(
    admin.getByRole("heading", { level: 1, name: /^Recepción R-\d{4}$/ }),
  ).toBeVisible();
  await admin.evaluate(() => Object.assign(window, { notReloaded: true }));

  await hears(admin, ":customers");
  // Reception corrects what the customer reports, on a phone: the admin's page lists it.
  const lucia = await as(browser, t.reception, PHONE);
  await lucia.goto(`/app/recepciones/${id}/corregir?paso=3`);
  await running(lucia);
  await lucia.getByLabel("Lo que dice el cliente").fill("Vibra el volante.");
  await lucia.getByRole("button", { name: "Guardar corrección" }).click();
  await expect(lucia).toHaveURL(new RegExp(`/app/recepciones/${id}$`));
  await expect(admin.getByRole("region", { name: "Lo anotado" })).toContainText(
    "Vibra el volante.",
  );
  await expect(
    admin.getByRole("region", { name: "Correcciones" }).getByRole("listitem"),
  ).toHaveCount(1);

  // The owner voids it: reception's open page says «Anulada», and why, and its «Corregir» go.
  await expect(
    lucia.getByRole("link", { name: /^Corregir/ }).first(),
  ).toBeVisible();
  await lucia.evaluate(() => Object.assign(window, { notReloaded: true }));
  await hears(lucia, ":customers");
  const owner = await as(browser, t.owner);
  await owner.goto(`/app/recepciones/${id}/anular`);
  await owner.getByLabel("Por qué la anula").fill("Se recibió por error.");
  await owner.getByRole("button", { name: "Anular recepción" }).click();
  await owner.getByRole("button", { name: "Sí, anular" }).click();
  await expect(owner).toHaveURL(new RegExp(`/app/recepciones/${id}$`));
  await expect(lucia.getByText("Queda solo para consulta")).toBeVisible();
  await expect(lucia.getByText("Motivo: Se recibió por error.")).toBeVisible();
  await expect(lucia.getByRole("link", { name: /^Corregir/ })).toHaveCount(0);
  for (const page of [admin, lucia])
    expect(await page.evaluate(() => "notReloaded" in window)).toBe(true);
});

test("an order moved on one screen moves on the other, on its reception and on the vehicle's page too (F3-A)", async ({
  browser,
}) => {
  const t = await team("ordenviva");
  const car = await vehicle(t, await customer(t, "Ana Ñ Orden"));
  const id = await atReceiving(t, car);
  await written(
    t.reception,
    `UPDATE receptions SET ${RECEIVED} WHERE id = $1 RETURNING id`,
    [id],
  );
  const { rows } = await db.query<{ id: string }>(
    "SELECT id FROM work_orders WHERE reception_id = $1",
    [id],
  );
  const order = `/app/ordenes/${rows[0].id}`;
  const admin = await as(browser, t.admin);
  const pages = [admin];
  for (const at of [order, `/app/recepciones/${id}`, `/app/vehiculos/${car}`]) {
    const page = at === order ? admin : await admin.context().newPage();
    if (page !== admin) pages.push(page);
    await page.goto(at);
    await expect(
      page.getByText("Recibido", { exact: true }).first(),
    ).toBeVisible();
    await page.evaluate(() => Object.assign(window, { notReloaded: true }));
    await hears(page, ":customers");
  }

  const lucia = await as(browser, t.reception, PHONE);
  await lucia.goto(order);
  await hears(lucia, ":customers");
  await lucia.getByRole("button", { name: "Empezar diagnóstico" }).click();
  for (const page of pages)
    await expect(
      page.getByText("Diagnóstico", { exact: true }).first(),
    ).toBeVisible();
  // The admin's one button is the next one, and it works from where the order is now.
  await admin.getByRole("button", { name: "Terminar diagnóstico" }).click();
  await expect(
    lucia.getByRole("button", { name: "Empezar reparación" }),
  ).toBeVisible();
  for (const page of pages)
    expect(await page.evaluate(() => "notReloaded" in window)).toBe(true);
});

test("a press held down while another person moves the order takes no step nobody read (F3-A)", async ({
  browser,
}) => {
  const t = await team("sostiene");
  const car = await vehicle(t, await customer(t, "Ana Ñ Sostiene"));
  const id = await atReceiving(t, car);
  await written(
    t.reception,
    `UPDATE receptions SET ${RECEIVED} WHERE id = $1 RETURNING id`,
    [id],
  );
  const { rows } = await db.query<{ id: string }>(
    "SELECT id FROM work_orders WHERE reception_id = $1",
    [id],
  );
  const page = await as(browser, t.reception);
  await page.goto(`/app/ordenes/${rows[0].id}`);
  const first = page.getByRole("button", { name: "Empezar diagnóstico" });
  await expect(first).toBeVisible();
  await hears(page, ":customers");
  const at = (await first.boundingBox())!;
  await page.mouse.move(at.x + 20, at.y + 20);
  await page.mouse.down();
  await written(
    t.admin,
    "INSERT INTO work_order_events (shop_id, order_id, to_state, revision) VALUES ($1, $2, 'diagnostico', 1) RETURNING id",
    [t.shopId, rows[0].id],
  );
  await expect(
    page.getByRole("button", { name: "Terminar diagnóstico" }),
  ).toBeVisible();
  await page.mouse.up();
  // Long enough for a move to be written, had one been sent.
  await page.waitForTimeout(1_000);
  const moved = await db.query(
    "SELECT to_state FROM work_order_events WHERE order_id = $1 ORDER BY seq",
    [rows[0].id],
  );
  expect(moved.rows.map((e) => e.to_state)).toEqual([
    "recibido",
    "diagnostico",
  ]);
});

test("a reason being written keeps the step it was for: another person's move is said, never taken under it, and the words go on with the order as it is (F3-A)", async ({
  browser,
}) => {
  const t = await team("escribe");
  const car = await vehicle(t, await customer(t, "Ana Ñ Escribe"));
  const id = await atReceiving(t, car);
  await written(
    t.reception,
    `UPDATE receptions SET ${RECEIVED} WHERE id = $1 RETURNING id`,
    [id],
  );
  const { rows } = await db.query<{ id: string }>(
    "SELECT id FROM work_orders WHERE reception_id = $1",
    [id],
  );
  const order = `/app/ordenes/${rows[0].id}`;
  const states = () =>
    db
      .query(
        "SELECT to_state FROM work_order_events WHERE order_id = $1 ORDER BY seq",
        [rows[0].id],
      )
      .then((r) => r.rows.map((e) => e.to_state));
  await written(
    t.reception,
    "INSERT INTO work_order_events (shop_id, order_id, to_state, revision) VALUES ($1, $2, 'diagnostico', 1) RETURNING id",
    [t.shopId, rows[0].id],
  );
  const lucia = await as(browser, t.reception, PHONE);
  await lucia.goto(`${order}/devolver`);
  const back = (to: string) =>
    lucia.getByRole("button", { name: `Devolver a «${to}»` });
  await expect(back("Recibido")).toBeVisible();
  await hears(lucia, ":customers");
  await lucia.getByLabel("Por qué vuelve").fill("Era otro carro.");

  const admin = await as(browser, t.admin);
  await admin.goto(order);
  await admin.getByRole("button", { name: "Terminar diagnóstico" }).click();
  await expect(
    lucia.getByText("La orden cambió mientras usted escribía"),
  ).toBeVisible();
  await expect(
    lucia.getByText("Ahora está en «Esperando aprobación»."),
  ).toBeVisible();
  // Sent as it was written for, it is refused with who moved it.
  await back("Recibido").click();
  await expect(
    toast(
      lucia,
      "alert",
      `${t.admin.name} ya la pasó a «Esperando aprobación». Así está ahora.`,
      "warning",
    ),
  ).toBeVisible();
  expect(await states()).toEqual(["recibido", "diagnostico", "aprobacion"]);

  await lucia
    .getByRole("button", { name: "Seguir con la orden como está" })
    .click();
  await expect(back("Diagnóstico")).toBeVisible();
  await expect(lucia.getByLabel("Por qué vuelve")).toHaveValue(
    "Era otro carro.",
  );
  await back("Diagnóstico").click();
  await expect(lucia).toHaveURL(new RegExp(`${order}$`));
  expect(await states()).toEqual([
    "recibido",
    "diagnostico",
    "aprobacion",
    "diagnostico",
  ]);
});

test("«Entregar» left open: untouched it follows the order with nothing said; with a name written, it says so and asks no reason once the order is ready; a reload says it too (F3-A)", async ({
  browser,
}) => {
  const t = await team("sigue");
  const car = await vehicle(t, await customer(t, "Ana Ñ Sigue"));
  const id = await atReceiving(t, car);
  await written(
    t.reception,
    `UPDATE receptions SET ${RECEIVED} WHERE id = $1 RETURNING id`,
    [id],
  );
  const { rows } = await db.query<{ id: string }>(
    "SELECT id FROM work_orders WHERE reception_id = $1",
    [id],
  );
  const to = (state: string, revision: number) =>
    written(
      t.admin,
      "INSERT INTO work_order_events (shop_id, order_id, to_state, revision) VALUES ($1, $2, $3::order_state, $4) RETURNING id",
      [t.shopId, rows[0].id, state, revision],
    );
  const lucia = await as(browser, t.reception, PHONE);
  await lucia.goto(`/app/ordenes/${rows[0].id}/entregar`);
  await expect(lucia.getByText("La orden está en «Recibido»")).toBeVisible();
  await hears(lucia, ":customers");
  const said = lucia.getByText("La orden cambió mientras usted escribía");

  await to("diagnostico", 1);
  await expect(lucia.getByText("La orden está en «Diagnóstico»")).toBeVisible();
  await expect(said).toHaveCount(0);

  const name = lucia.getByLabel("Nombre de quien se lo lleva");
  await lucia.locator("label").filter({ hasText: "Otra persona" }).click();
  await name.fill("Beto Ñ Hijo");
  await to("aprobacion", 2);
  await expect(said).toBeVisible();
  await lucia.reload();
  await expect(name).toHaveValue("Beto Ñ Hijo");
  await expect(said).toBeVisible();
  await hears(lucia, ":customers");
  await to("reparacion", 3);
  await to("listo", 4);
  await expect(lucia.getByText("Ahora está en «Listo».")).toBeVisible();
  await lucia
    .getByRole("button", { name: "Seguir con la orden como está" })
    .click();
  await expect(said).toHaveCount(0);
  await expect(name).toHaveValue("Beto Ñ Hijo");
  await expect(lucia.getByLabel("Por qué se va sin terminar")).toHaveCount(0);
  await lucia.getByRole("button", { name: "Entregar", exact: true }).click();
  await expect(lucia.getByText("Se lo llevó Beto Ñ Hijo")).toBeVisible();
});

test("«Entregar» refused before the scripts: what is typed after keeps the cursor when the page follows another's change (F3-A)", async ({
  browser,
}) => {
  const t = await team("cursor");
  const car = await vehicle(t, await customer(t, "Ana Ñ Cursor"));
  const id = await atReceiving(t, car);
  await written(
    t.reception,
    `UPDATE receptions SET ${RECEIVED} WHERE id = $1 RETURNING id`,
    [id],
  );
  const { rows } = await db.query<{ id: string }>(
    "SELECT id FROM work_orders WHERE reception_id = $1",
    [id],
  );
  const lucia = await as(browser, t.reception, PHONE);
  const scripts = "**/_next/static/chunks/**/*.js";
  await lucia.route(scripts, (r) => r.abort());
  await lucia.goto(`/app/ordenes/${rows[0].id}/entregar`);
  await lucia.getByRole("button", { name: "Entregar", exact: true }).click();
  await expect(lucia).toHaveURL(/respuesta=/);
  await lucia.unroute(scripts);
  await lucia.goto(lucia.url());
  await hears(lucia, ":customers");
  const why = lucia.getByLabel("Por qué se va sin terminar");
  await why.fill("Lo lleva");
  await written(
    t.admin,
    "INSERT INTO work_order_events (shop_id, order_id, to_state, revision) VALUES ($1, $2, 'diagnostico', 1) RETURNING id",
    [t.shopId, rows[0].id],
  );
  await expect(
    lucia.getByText("La orden cambió mientras usted escribía"),
  ).toBeVisible();
  await expect(why).toBeFocused();
});

test("a correction typed on a page left open keeps the revision it showed through the shop's live fetches: refused, never written over another's (F2-H2)", async ({
  browser,
}) => {
  const t = await team("dejada");
  const ana = await customer(t, "Ana Ñ Dejada");
  const id = await atReceiving(t, await vehicle(t, ana));
  await written(
    t.reception,
    `UPDATE receptions SET reported = 'Chilla al frenar.', ${RECEIVED} WHERE id = $1 RETURNING id`,
    [id],
  );
  const admin = await as(browser, t.admin);
  await admin.goto(`/app/recepciones/${id}/corregir?paso=3`);
  await running(admin);
  const said = admin.getByLabel("Lo que dice el cliente");
  await expect(said).toHaveValue("Chilla al frenar.");
  await said.fill("La corrigió la administradora.");

  // The owner corrects the same part; then a draft started in the shop makes the admin's page fetch again.
  const owner = await as(browser, t.owner);
  await owner.goto(`/app/recepciones/${id}/corregir?paso=3`);
  await running(owner);
  await owner
    .getByLabel("Lo que dice el cliente")
    .fill("La corrigió la dueña.");
  await owner.getByRole("button", { name: "Guardar corrección" }).click();
  await expect(owner).toHaveURL(new RegExp(`/app/recepciones/${id}`));
  await hears(admin, ":receptions");
  await draft(t, await vehicle(t, ana));
  await expect(recibir(admin)).toHaveAccessibleName("Recibir, 1 en curso");

  // What the admin typed stays, on the page as it was read: its save is refused, next to the owner's correction (F2-K2).
  await expect(said).toHaveValue("La corrigió la administradora.");
  await admin.getByRole("button", { name: "Guardar corrección" }).click();
  await expect(
    admin.getByRole("dialog", {
      name: `${t.owner.name} guardó esta parte mientras usted escribía`,
    }),
  ).toContainText("La corrigió la dueña.");
  expect((await saved(id)).reported).toBe("La corrigió la dueña.");
});
