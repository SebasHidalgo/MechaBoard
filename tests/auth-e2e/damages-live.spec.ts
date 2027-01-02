import type {
  Browser,
  BrowserContext,
  Page,
  WebSocketRoute,
} from "@playwright/test";
import pg from "pg";
import { signIn } from "../support/auth";
import {
  arranged,
  drawn,
  marked,
  next,
  running,
  STEP_6,
  stepUrl,
  tap,
  throughReading,
  zoneButton,
  type Person,
} from "../support/damages";
import { fileOf } from "../support/drawing-files";
import { receiveAsOwner } from "../support/received";
import { drafted, running as scripted } from "../support/edit-forms";
import { hears, isLiveFetch, nudge, presence } from "../support/live";
import { markedBefore } from "../support/marked-before";
import { pastGuard } from "../support/past-guard";
import { expect, test } from "../support/test";
import { toast } from "../support/toasts";

// Step 5 shared by two people (F2-G; docs/realtime.md): a mark made on one phone reaches the other, and two saves at once ask.
const db = new pg.Pool({ connectionString: process.env.DIRECT_URL });
test.afterAll(() => db.end());
const { team, written, draft, saved } = arranged(db);

const PHONE = { width: 390, height: 844 };
// Each person in a context of their own, closed after the test, pass or fail.
const opened: BrowserContext[] = [];
test.afterEach(async () => {
  await Promise.all(opened.splice(0).map((c) => c.close()));
});
// Who signs in, or a page of theirs: the same session, with no second code.
async function as(browser: Browser, who: Person | Page, viewport = PHONE) {
  const signed =
    "email" in who ? undefined : await who.context().storageState();
  const context = await browser.newContext({
    viewport,
    storageState: signed,
  });
  opened.push(context);
  const page = await context.newPage();
  if ("email" in who) await signIn(page, who.email);
  return page;
}
// A page's live channel, cut and mended as a phone's network does.
async function channel(page: Page) {
  let cut = false;
  const open: WebSocketRoute[] = [];
  await page.routeWebSocket(/\/realtime\/v1\/websocket/, (ws) => {
    if (cut) void ws.close({ code: 1006 });
    else open.push(ws, ws.connectToServer());
  });
  return {
    cut: async () => {
      cut = true;
      await Promise.all(open.splice(0).map((ws) => ws.close({ code: 1006 })));
    },
    mend: () => {
      cut = false;
    },
  };
}
const CHANGED = /^Alguien más guardó esta recepción/;
// A zone marked through its sheet.
async function mark(page: Page, zone: string, name: string, kind: string) {
  await tap(page, zone);
  const sheet = page.getByRole("dialog", { name });
  await sheet.getByRole("button", { name: kind }).click();
  await sheet.getByRole("button", { name: "Listo" }).click();
  await expect(sheet).toBeHidden();
}

test.afterEach(async () => {
  const log = (globalThis as any).__log as string[] | undefined;
  if (log && test.info().status !== test.info().expectedStatus)
    console.log("DIAG DRAWING\n" + log.slice(-200).map((l) => "DIAG " + l).join("\n"));
});

test("two phones on the damages' step: a mark made on one appears on the other; an editor left open is never drawn over, and «Ver cambios» compares", async ({
  browser,
}) => {
  const t = await team("vivo");
  const d = await draft(t, "suv");
  const owner = await as(browser, t.owner);
  const lucia = await as(browser, t.reception);
  await owner.goto(stepUrl(d.id));
  await lucia.goto(stepUrl(d.id));
  await expect(running(owner)).toBeVisible();
  for (const page of [owner, lucia]) await hears(page, `:reception:${d.id}`);
  await expect(presence(owner)).toHaveText(
    `${t.reception.name} también está en esta recepción, en el paso 5, Daños visibles.`,
  );

  // Nothing unsaved on the owner's side: the drawing gets the mark, and says who made it.
  await mark(lucia, "hood", "Capó", "Golpe");
  await next(lucia);
  await expect(lucia).toHaveURL(STEP_6);
  await expect(drawn(owner, "hood")).toHaveAttribute("data-marked", "");
  await expect(marked(owner).getByRole("listitem")).toHaveText([
    /Capó\s*Golpe/,
  ]);
  await expect(
    owner.getByText(`${t.reception.name} actualizó este paso.`),
  ).toBeVisible();

  // The owner has a zone's editor open, nothing chosen yet: another save draws nothing under it.
  await tap(owner, "roof");
  const roof = owner.getByRole("dialog", { name: "Techo" });
  await expect(roof).toBeVisible();
  await lucia.goto(stepUrl(d.id));
  await expect(running(lucia)).toBeVisible();
  await mark(lucia, "tailgate", "Compuerta", "Óxido");
  // Each render of the step carries a new token: the owner's page has it once her save reached it.
  const token = owner.locator('input[name="formToken"]');
  const before = await token.inputValue();
  await next(lucia);
  await expect(lucia).toHaveURL(STEP_6);
  await expect(token).not.toHaveValue(before);
  await expect(roof).toBeVisible();
  await expect(drawn(owner, "tailgate")).not.toHaveAttribute("data-marked");
  // A kind chosen now is something unsaved: the notice says who saved meanwhile.
  await roof.getByRole("button", { name: "Rayón" }).click();
  await expect(
    owner.getByText(
      `${t.reception.name} guardó este paso mientras usted escribía`,
    ),
  ).toBeVisible();
  await roof.getByRole("button", { name: "Listo" }).click();
  await expect(drawn(owner, "roof")).toHaveAttribute("data-marked", "");
  await expect(drawn(owner, "tailgate")).not.toHaveAttribute("data-marked");

  // Both versions in words; hers kept, on purpose, with its line in the trail.
  await owner.getByRole("button", { name: "Ver cambios" }).click();
  const dialog = owner.getByRole("dialog");
  await expect(dialog).toContainText("Daños");
  await expect(dialog).toContainText("Compuerta: óxido");
  await expect(dialog).toContainText("Techo: rayón");
  await dialog.getByRole("button", { name: "Guardar lo mío" }).click();
  await expect(toast(owner, "status", "Se guardó lo suyo.")).toBeVisible();
  expect(await saved(d.id)).toMatchObject({
    damage_drawing: "suv",
    damages: [
      { zone: "hood", kinds: ["dent"] },
      { zone: "roof", kinds: ["scratch"] },
    ],
    updated_by: t.owner.id,
  });
  const { rows } = await db.query(
    "SELECT actor_id, detail FROM membership_events WHERE vehicle_id = $1 AND action = 'reception.replaced'",
    [d.vehicle],
  );
  expect(rows).toEqual([{ actor_id: t.owner.id, detail: "damages" }]);
});

test("both save the damages at once, on phones: the dialog, and «Usar lo de …» draws theirs", async ({
  browser,
}) => {
  const t = await team("choque");
  const d = await draft(t);
  const owner = await as(browser, t.owner);
  // The owner's screen hears nothing: the save itself meets the other one.
  await owner.routeWebSocket(/\/realtime\/v1\/websocket/, (ws) =>
    ws.close({ code: 1006 }),
  );
  const lucia = await as(browser, t.reception);
  await owner.goto(stepUrl(d.id));
  await lucia.goto(stepUrl(d.id));
  await expect(running(owner)).toBeVisible();

  await mark(lucia, "trunk", "Maletero", "Golpe");
  await next(lucia);
  await expect(lucia).toHaveURL(STEP_6);
  await mark(owner, "hood", "Capó", "Rayón");
  await next(owner);
  const dialog = owner.getByRole("dialog");
  await expect(dialog).toContainText(
    `${t.reception.name} guardó este paso mientras usted escribía`,
  );
  await expect(dialog).toContainText("Maletero: golpe");
  await expect(dialog).toContainText("Capó: rayón");
  // The refused save left her mark where it was, under the dialog.
  await expect(drawn(owner, "hood")).toHaveAttribute("data-marked", "");
  await expect(drawn(owner, "trunk")).not.toHaveAttribute("data-marked");
  await dialog
    .getByRole("button", { name: `Usar lo de ${t.reception.name}` })
    .click();
  await expect(dialog).toBeHidden();
  await expect(drawn(owner, "trunk")).toHaveAttribute("data-marked", "");
  await expect(drawn(owner, "hood")).not.toHaveAttribute("data-marked");
  await expect(marked(owner).getByRole("listitem")).toHaveText([
    /Maletero\s*Golpe/,
  ]);
  expect(await saved(d.id)).toMatchObject({
    damages: [{ zone: "trunk", kinds: ["dent"] }],
    updated_by: t.reception.id,
  });
});

test("on a computer, a part's editor open over the drawing is never drawn over, with nothing chosen in it yet", async ({
  browser,
}) => {
  const t = await team("panel");
  const d = await draft(t);
  const owner = await as(browser, t.owner, { width: 1280, height: 900 });
  const lucia = await as(browser, t.reception);
  await owner.goto(stepUrl(d.id));
  await lucia.goto(stepUrl(d.id));
  await expect(running(owner)).toBeVisible();
  await expect(running(lucia)).toBeVisible();
  await hears(owner, `:reception:${d.id}`);

  // The roof's editor open, and the cursor in no field, nor on it: Safari leaves a tapped button without the focus.
  await tap(owner, "roof");
  const kinds = owner.getByRole("group", { name: "Daños", exact: true });
  await expect(kinds).toBeVisible();
  await owner.evaluate(() =>
    (document.activeElement as HTMLElement | null)?.blur(),
  );
  await mark(lucia, "trunk", "Maletero", "Golpe");
  const token = owner.locator('input[name="formToken"]');
  const before = await token.inputValue();
  await next(lucia);
  await expect(lucia).toHaveURL(STEP_6);
  await expect(token).not.toHaveValue(before);
  await expect(kinds).toBeVisible();
  await expect(drawn(owner, "trunk")).not.toHaveAttribute("data-marked");
  await kinds.getByRole("button", { name: "Rayón" }).click();
  await expect(
    owner.getByText(
      `${t.reception.name} guardó este paso mientras usted escribía`,
    ),
  ).toBeVisible();
});

test("a reception discarded while someone marks: the marks stay to read, and «Empezar otra con esto» starts again with them", async ({
  browser,
}) => {
  const t = await team("idas");
  const d = await draft(t);
  const owner = await as(browser, t.owner);
  const lucia = await as(browser, t.reception);
  await lucia.goto(stepUrl(d.id));
  await expect(running(lucia)).toBeVisible();
  await mark(lucia, "hood", "Capó", "Golpe");
  await pastGuard(db, "receptions", ["receptions_guard"], (c) =>
    c.query("UPDATE receptions SET reported = NULL WHERE id = $1", [d.id]),
  );
  await next(lucia);
  const refusal = toast(
    lucia,
    "alert",
    "Primero anote lo que reporta el cliente, en el paso 3.",
  );
  await expect(refusal).toBeVisible();
  await hears(lucia, `:reception:${d.id}`);
  await owner.goto(stepUrl(d.id));
  await owner.getByRole("button", { name: "Descartar recepción" }).click();
  await owner
    .getByRole("dialog")
    .getByRole("button", { name: "Descartar", exact: true })
    .click();
  await expect(owner).toHaveURL(/\/app\/recibir$/);
  await expect(
    lucia.getByRole("heading", { level: 1, name: "Esta recepción ya no está" }),
  ).toBeVisible();
  await expect(refusal).toHaveCount(0);
  const kept = lucia.getByRole("textbox", { name: "Daños" });
  await expect(kept).toHaveValue("Capó: golpe");
  await expect(kept).not.toBeEditable();

  // A new draft at the report's step, required and never carried (F2-H3); past it, the mark on its drawing, not saved until «Seguir».
  await lucia
    .getByRole("button", { name: "Empezar otra con esto", exact: true })
    .click();
  await expect(lucia).toHaveURL(
    (url) =>
      url.searchParams.get("paso") === "3" &&
      /^[0-9a-f-]{36}$/.test(url.searchParams.get("recepcion") ?? "") &&
      url.searchParams.get("recepcion") !== d.id,
  );
  await expect(
    toast(
      lucia,
      "status",
      "Primero anote lo que reporta el cliente: lo que escribió vuelve en su paso.",
    ),
  ).toBeVisible();
  const second = new URL(lucia.url()).searchParams.get("recepcion")!;
  await throughReading(lucia);
  await expect(drawn(lucia, "hood")).toHaveAttribute("data-marked", "");
  await expect(marked(lucia).getByRole("listitem")).toHaveText([
    /Capó\s*Golpe/,
  ]);
  // All of it came: nothing is said of what did not.
  await expect(toast(lucia, "alert", /No se pudo pasar/)).toHaveCount(0);
  expect((await saved(second)).damages).toBeNull();
  await next(lucia);
  await expect(lucia).toHaveURL(STEP_6);
  expect(await saved(second)).toMatchObject({
    damages: [{ zone: "hood", kinds: ["dent"] }],
  });
});

test("a reception with marks of before discarded: «Empezar otra con esto» brings the ones its parts still offer, and says which it left", async ({
  browser,
}) => {
  const t = await team("viejas");
  const d = await draft(t);
  await markedBefore(db, d.id, [
    { zone: "hood", kind: "dent" },
    { zone: "windshield", kind: "other", note: "Sin empaque" },
  ]);
  const lucia = await as(browser, t.reception);
  await lucia.goto(stepUrl(d.id));
  await expect(marked(lucia).getByRole("listitem")).toHaveCount(2);
  // Something not saved: only that is offered to start again with.
  await mark(lucia, "roof", "Techo", "Rayón");
  const owner = await as(browser, t.owner);
  await owner.goto(stepUrl(d.id));
  await owner.getByRole("button", { name: "Descartar recepción" }).click();
  await owner
    .getByRole("dialog")
    .getByRole("button", { name: "Descartar", exact: true })
    .click();
  await lucia
    .getByRole("button", { name: "Empezar otra con esto", exact: true })
    .click();
  await expect(lucia).toHaveURL(/&paso=3/);
  const second = new URL(lucia.url()).searchParams.get("recepcion")!;
  await throughReading(lucia);
  await expect(marked(lucia).getByRole("listitem")).toHaveText([
    /Capó\s*Golpe/,
    /Techo\s*Rayón/,
  ]);
  await expect(
    toast(
      lucia,
      "alert",
      "No se pudo pasar a esta recepción: Parabrisas: otro (Sin empaque). Márquelo de nuevo.",
      "warning",
    ),
  ).toBeVisible();
  // Nothing of it stays behind to hold the step.
  await next(lucia);
  await expect(lucia).toHaveURL(STEP_6);
  expect((await saved(second)).damages).toEqual([
    { zone: "hood", kinds: ["dent"] },
    { zone: "roof", kinds: ["scratch"] },
  ]);
});

test("the vehicle's type changed on another screen while someone marks: the drawing follows at once, and says what went", async ({
  browser,
}) => {
  const t = await team("tipo");
  const d = await draft(t);
  const lucia = await as(browser, t.reception);
  await lucia.goto(stepUrl(d.id));
  await expect(running(lucia)).toBeVisible();
  await mark(lucia, "hood", "Capó", "Rayón");
  await mark(lucia, "trunk", "Maletero", "Golpe");
  // A step hears its vehicle too: the change's own signal brings the page (the database sends it), with no save of the draft.
  const before = await saved(d.id);
  await hears(lucia, ":customers");
  await written(
    t.owner,
    "UPDATE vehicles SET type = 'pickup' WHERE id = $1 RETURNING id",
    [d.vehicle],
  );
  // The pickup's drawing: the hood's mark stays, the trunk's has no place on it.
  await expect(zoneButton(lucia, "bed")).toHaveCount(1);
  await expect(zoneButton(lucia, "trunk")).toHaveCount(0);
  await expect(
    lucia.getByText("El tipo del vehículo cambió", { exact: true }),
  ).toBeVisible();
  await expect(lucia.getByText("El dibujo es otro ahora")).toBeVisible();
  expect(await saved(d.id)).toEqual(before);
  await expect(marked(lucia).getByRole("listitem")).toHaveText([
    /Capó\s*Rayón/,
  ]);
  await next(lucia);
  await expect(lucia).toHaveURL(STEP_6);
  expect(await saved(d.id)).toMatchObject({
    damage_drawing: "pickup",
    damages: [{ zone: "hood", kinds: ["scratch"] }],
  });
});

test("the vehicle's type changed with a part open: a part the new drawing lacks closes, and the others open", async ({
  browser,
}) => {
  const t = await team("abierta");
  for (const viewport of [PHONE, { width: 1440, height: 900 }]) {
    const d = await draft(t);
    const page = await as(browser, t.reception, viewport);
    await page.goto(stepUrl(d.id));
    await expect(running(page)).toBeVisible();
    await tap(page, "trunk");
    await expect(page.getByRole("dialog", { name: "Maletero" })).toBeVisible();
    await hears(page, ":customers");
    await written(
      t.owner,
      "UPDATE vehicles SET type = 'pickup' WHERE id = $1 RETURNING id",
      [d.vehicle],
    );
    await expect(page.locator('[data-part="bed"]')).toHaveCount(1);
    await expect(page.locator("[data-zone-editor]")).toHaveCount(0);
    await tap(page, "bed");
    await expect(
      page
        .getByRole("dialog", { name: "Cajón" })
        .getByRole("group", { name: "Daños" })
        .getByRole("button"),
    ).toHaveText(["Rayón", "Golpe", "Óxido"]);
    await page.context().close();
  }
});

// WebKit asks for the file three times and Chromium twice: each try waits in its turn, and the test never needs one to come.
for (const held of [1, 2, 3])
  test(`a drawing that fails as a live fetch is answered, from its try ${held} on, leaves the step with its scripts: it says so, and the list marks (F3-B)`, async ({
    browser,
  }) => {
    const t = await team(`cruzado${held}`);
    const d = await draft(t, "suv");
    const first = await as(browser, t.reception);
    const page = await as(browser, first);
    const own = await fileOf(first, "suv", stepUrl(d.id));
    const fetched = page.waitForEvent(
      "requestfinished",
      (r) => r.method() === "POST" && isLiveFetch(r.postData()),
    );
    let asked = 0;
    await page.route(own, async (r) => {
      asked += 1;
      if (asked >= held) await fetched;
      await r.abort();
    });
    await page.goto(stepUrl(d.id), { waitUntil: "commit" });
    await hears(page, `person:${t.reception.id}`);
    await nudge(db, t.reception.id);
    await fetched;
    await expect(
      page.getByText(
        "No se pudo cargar el dibujo. Marque los daños en la lista.",
      ),
    ).toBeVisible();
    await page
      .getByRole("group", { name: "Capó", exact: true })
      .locator("label")
      .filter({ hasText: "Golpe" })
      .click();
    await expect(marked(page).getByRole("listitem")).toHaveText([
      /Capó\s*Golpe/,
    ]);
  });

test("a drawing that did not arrive, then another type's that does: the list it opened folds away, and is back with the first type", async ({
  browser,
}) => {
  const t = await team("otrotipo");
  const d = await draft(t, "suv");
  const first = await as(browser, t.reception);
  const page = await as(browser, first);
  const own = await fileOf(first, "suv", stepUrl(d.id));
  const log: string[] = [];
  const t0 = Date.now();
  const note = (x: string) => log.push(`${Date.now() - t0} ${x}`);
  (globalThis as any).__log = log;
  page.on("console", (m) => note(`console ${m.type()} ${m.text().slice(0, 300)}`));
  page.on("request", (r) => note(`request ${r.resourceType()} ${r.url().slice(0, 140)}`));
  page.on("requestfailed", (r) => note(`failed ${r.url().slice(0, 140)}`));
  page.on("requestfinished", (r) => own(new URL(r.url())) && note(`FINISHED ${r.url().slice(0, 140)}`));
  page.on("framenavigated", (f) => note(`navigated ${f.url()}`));
  await page.route(own, (r) => {
    note("route aborts");
    return r.abort();
  });
  await page.goto(stepUrl(d.id));
  const hood = page.getByRole("group", { name: "Capó", exact: true });
  await expect(hood).toBeVisible();
  await hears(page, ":customers");
  const is = (type: string) =>
    written(
      t.owner,
      "UPDATE vehicles SET type = $2 WHERE id = $1 RETURNING id",
      [d.vehicle, type],
    );
  await is("automobile");
  await expect(drawn(page, "hood")).toBeVisible();
  await expect(hood).toBeHidden();
  await expect(page.getByText("Marcar en una lista")).toBeHidden();
  await is("suv");
  await expect(hood).toBeVisible();
});

test("a reception whose only mark is one of before, discarded: «Empezar otra con esto» leaves the step to answer, never «Sin daños visibles»", async ({
  browser,
}) => {
  const t = await team("sola");
  const d = await draft(t);
  await markedBefore(db, d.id, [{ zone: "windshield", kind: "other" }]);
  const lucia = await as(browser, t.reception);
  await lucia.goto(stepUrl(d.id));
  await expect(running(lucia)).toBeVisible();
  await tap(lucia, "windshield");
  await lucia.getByRole("textbox", { name: /^Nota/ }).fill("Sin empaque");
  await lucia.getByRole("button", { name: "Listo" }).click();
  const owner = await as(browser, t.owner);
  await owner.goto(stepUrl(d.id));
  await owner.getByRole("button", { name: "Descartar recepción" }).click();
  await owner
    .getByRole("dialog")
    .getByRole("button", { name: "Descartar", exact: true })
    .click();
  await lucia
    .getByRole("button", { name: "Empezar otra con esto", exact: true })
    .click();
  await expect(lucia).toHaveURL(/&paso=3/);
  await throughReading(lucia);
  await expect(
    toast(
      lucia,
      "alert",
      "No se pudo pasar a esta recepción: Parabrisas: otro (Sin empaque). Márquelo de nuevo.",
      "warning",
    ),
  ).toBeVisible();
  await expect(running(lucia)).toBeVisible();
  await expect(
    lucia.getByRole("checkbox", { name: "Sin daños visibles" }),
  ).not.toBeChecked();
  await next(lucia);
  await expect(lucia).toHaveURL(/&paso=5$/);
  await expect(
    toast(
      lucia,
      "alert",
      "Marque al menos un daño, o marque «Sin daños visibles».",
    ),
  ).toBeVisible();
});

test("«Guardar lo mío» with a damage of before that the other save took out: the comparison closes, its part says so and offers its own", async ({
  browser,
}) => {
  const t = await team("quitado");
  const d = await draft(t);
  await markedBefore(db, d.id, [
    { zone: "windshield", kind: "other", note: "Sin empaque" },
  ]);
  const owner = await as(browser, t.owner);
  const lucia = await as(browser, t.reception);
  await owner.goto(stepUrl(d.id));
  await lucia.goto(stepUrl(d.id));
  await expect(running(lucia)).toBeVisible();
  await hears(lucia, `:reception:${d.id}`);
  await mark(lucia, "hood", "Capó", "Golpe");
  await owner.getByRole("button", { name: "Quitar: Parabrisas" }).click();
  await mark(owner, "roof", "Techo", "Rayón");
  await next(owner);
  await expect(owner).toHaveURL(STEP_6);
  await lucia.getByRole("button", { name: "Ver cambios" }).click();
  const dialog = lucia.getByRole("dialog");
  await dialog.getByRole("button", { name: "Guardar lo mío" }).click();
  const refusal = toast(
    lucia,
    "alert",
    "Parabrisas: elija los daños que esta parte ofrece.",
  );
  await expect(refusal).toBeVisible();
  await expect(dialog).toHaveCount(0);
  const glass = lucia.getByRole("group", { name: "Parabrisas", exact: true });
  await expect(glass.getByRole("checkbox")).toHaveCount(2);
  await expect(glass.getByRole("textbox")).toHaveValue("Sin empaque");
  await glass.locator("label").filter({ hasText: "Quebrado" }).click();
  await expect(refusal).toHaveCount(0);
  await next(lucia);
  await dialog.getByRole("button", { name: "Guardar lo mío" }).click();
  await expect(toast(lucia, "status", "Se guardó lo suyo.")).toBeVisible();
  // Saved, there is nothing left to choose between.
  await expect(dialog).toHaveCount(0);
  await expect(marked(lucia).getByRole("listitem")).toHaveText([
    /Capó\s*Golpe/,
    /Parabrisas\s*Quebrado · Sin empaque/,
  ]);
  expect((await saved(d.id)).damages).toEqual([
    { zone: "hood", kinds: ["dent"] },
    { zone: "windshield", kinds: ["broken"], note: "Sin empaque" },
  ]);
});

test("a save refused for a damage of before, then another save by the other person: the marks here stay as they were", async ({
  browser,
}) => {
  const t = await team("segunda");
  const d = await draft(t);
  await markedBefore(db, d.id, [
    { zone: "hood", kind: "other", note: "Raro" },
    { zone: "windshield", kind: "other" },
  ]);
  const owner = await as(browser, t.owner);
  const lucia = await as(browser, t.reception);
  await owner.goto(stepUrl(d.id));
  await lucia.goto(stepUrl(d.id));
  await expect(running(lucia)).toBeVisible();
  await hears(lucia, `:reception:${d.id}`);
  await mark(lucia, "roof", "Techo", "Golpe");
  await owner.getByRole("button", { name: "Quitar: Parabrisas" }).click();
  await next(owner);
  await expect(owner).toHaveURL(STEP_6);
  await lucia.getByRole("button", { name: "Ver cambios" }).click();
  const dialog = lucia.getByRole("dialog");
  await dialog.getByRole("button", { name: "Guardar lo mío" }).click();
  await expect(
    toast(lucia, "alert", "Parabrisas: elija los daños que esta parte ofrece."),
  ).toBeVisible();
  const token = lucia.locator('input[name="formToken"]');
  const before = await token.inputValue();
  await owner.goto(stepUrl(d.id));
  await expect(running(owner)).toBeVisible();
  await owner.getByRole("button", { name: "Quitar: Capó" }).click();
  await mark(owner, "trunk", "Maletero", "Golpe");
  await next(owner);
  await expect(owner).toHaveURL(STEP_6);
  await expect(token).not.toHaveValue(before);
  await expect(marked(lucia).getByRole("listitem")).toHaveText([
    /Capó\s*Otro · Raro/,
    /Techo\s*Golpe/,
  ]);
});

test("a problem goes with what it was about: drawn again from another person's save, by itself or by «Usar lo de …»", async ({
  browser,
}) => {
  const t = await team("viejo");
  const d = await draft(t);
  const owner = await as(browser, t.owner);
  const lucia = await as(browser, t.reception);
  await owner.goto(stepUrl(d.id));
  await lucia.goto(stepUrl(d.id));
  await expect(running(lucia)).toBeVisible();
  await hears(lucia, `:reception:${d.id}`);
  // «Seguir» with nothing marked, then the other's mark arrives.
  await next(lucia);
  const nothing = toast(
    lucia,
    "alert",
    "Marque al menos un daño, o marque «Sin daños visibles».",
  );
  await expect(nothing).toBeVisible();
  await mark(owner, "hood", "Capó", "Golpe");
  await next(owner);
  await expect(owner).toHaveURL(STEP_6);
  await expect(marked(lucia).getByRole("listitem")).toHaveText([
    /Capó\s*Golpe/,
  ]);
  await expect(nothing).toHaveCount(0);
  // A note without its damage, refused; then the other's marks taken.
  const roof = lucia.getByRole("group", { name: "Techo", exact: true });
  await lucia.locator('[name="note_roof"]').evaluate((f: HTMLInputElement) => {
    f.value = "Junto a la antena";
  });
  await next(lucia);
  const text = "Techo: elija qué daño tiene, o borre la nota.";
  await expect(toast(lucia, "alert", text)).toBeVisible();
  await expect(roof).toHaveAccessibleDescription(text);
  await owner.goto(stepUrl(d.id));
  await expect(running(owner)).toBeVisible();
  await mark(owner, "trunk", "Maletero", "Golpe");
  await next(owner);
  await expect(owner).toHaveURL(STEP_6);
  // The note is this person's, and waits with its choice.
  await lucia.getByRole("button", { name: "Ver cambios" }).click();
  await lucia
    .getByRole("dialog")
    .getByRole("button", { name: `Usar lo de ${t.owner.name}` })
    .click();
  await expect(marked(lucia).getByRole("listitem")).toHaveText([
    /Capó\s*Golpe/,
    /Maletero\s*Golpe/,
  ]);
  await expect(lucia.getByText(text)).toHaveCount(0);
  await expect(roof).toBeHidden();
});

for (const [who, notice] of [
  ["another person", true],
  ["the same person, in another tab,", false],
] as const)
  test(`«Seguir» with nothing typed, just after ${who} saved the step: it says so, draws what was saved, and the next «Seguir» goes on`, async ({
    browser,
  }) => {
    const t = await team("justo");
    const d = await draft(t);
    await markedBefore(db, d.id, [{ zone: "hood", kind: "dent" }]);
    const lucia = await as(browser, t.reception);
    // Her page hears nothing at first: the save itself meets the other one.
    const live = await channel(lucia);
    await live.cut();
    await lucia.goto(stepUrl(d.id));
    await expect(running(lucia)).toBeVisible();
    const other = await as(browser, notice ? t.owner : lucia);
    await other.goto(stepUrl(d.id));
    await mark(other, "trunk", "Maletero", "Golpe");
    await next(other);
    await expect(other).toHaveURL(STEP_6);
    await next(lucia);
    await expect(marked(lucia).getByRole("listitem")).toHaveText([
      /Capó\s*Golpe/,
      /Maletero\s*Golpe/,
    ]);
    const said = toast(
      lucia,
      "alert",
      "Alguien más guardó esta recepción mientras usted la tenía abierta. Revise cómo quedó y guarde de nuevo.",
      "warning",
    );
    await expect(said).toBeVisible();
    await expect(
      lucia.getByText(`${t.owner.name} actualizó este paso.`),
    ).toHaveCount(notice ? 1 : 0);
    // Closed, it stays closed: a later save draws the step once the cursor leaves it, and says only its own.
    await said.getByRole("button", { name: "Cerrar aviso" }).click();
    await expect(said).toHaveCount(0);
    live.mend();
    await lucia.getByRole("button", { name: /^Cambiar Capó/ }).focus();
    const token = lucia.locator('input[name="formToken"]');
    const before = await token.inputValue();
    await other.goto(stepUrl(d.id));
    await mark(other, "front", "Frente", "Golpe");
    await next(other);
    await expect(other).toHaveURL(STEP_6);
    await hears(lucia, `:reception:${d.id}`);
    await expect(token).not.toHaveValue(before);
    await expect(marked(lucia).getByRole("listitem")).toHaveCount(2);
    await lucia.getByRole("button", { name: "Seguir" }).focus();
    await expect(marked(lucia).getByRole("listitem")).toHaveCount(3);
    await expect(said).toHaveCount(0);
    await next(lucia);
    await expect(lucia).toHaveURL(STEP_6);
  });

test("a note without its damage is still unsaved after another step is saved elsewhere: leaving asks", async ({
  browser,
}) => {
  const t = await team("sigue");
  const d = await draft(t);
  const owner = await as(browser, t.owner);
  const lucia = await as(browser, t.reception);
  await lucia.goto(stepUrl(d.id));
  await expect(running(lucia)).toBeVisible();
  await hears(lucia, `:reception:${d.id}`);
  await lucia.locator('[name="note_roof"]').evaluate((f: HTMLInputElement) => {
    f.value = "Junto";
  });
  await next(lucia);
  const roof = lucia.getByRole("group", { name: "Techo", exact: true });
  await roof.getByRole("textbox").fill("Junto a la antena");
  const token = lucia.locator('input[name="formToken"]');
  const before = await token.inputValue();
  await owner.goto(stepUrl(d.id, 3));
  await owner.getByRole("textbox").first().fill("Suena al doblar.");
  await next(owner);
  await expect(owner).toHaveURL(/&paso=4$/);
  await expect(token).not.toHaveValue(before);
  await expect(roof.getByRole("textbox")).toHaveValue("Junto a la antena");
  await lucia.getByRole("link", { name: "Salir" }).click();
  await expect(
    lucia.getByRole("dialog", { name: "¿Guarda los cambios antes de salir?" }),
  ).toBeVisible();
});

test("a correction's refused part, then «Usar lo de …»: the toast goes with what it was about", async ({
  browser,
}) => {
  const t = await team("corrige");
  const d = await draft(t);
  await receiveAsOwner(db, "id = $1", [d.id], {
    set: `damages = '[{"zone":"hood","kinds":["dent"]}]'`,
  });
  const correct = `/app/recepciones/${d.id}/corregir?paso=5`;
  const owner = await as(browser, t.owner);
  const lucia = await as(browser, t.reception);
  await lucia.goto(correct);
  await expect(running(lucia)).toBeVisible();
  await hears(lucia, ":customers");
  await mark(lucia, "front", "Frente", "Golpe");
  await lucia.locator('[name="note_trunk"]').evaluate((f: HTMLInputElement) => {
    f.value = "Junto al logo";
  });
  const save = { name: "Guardar corrección" };
  await lucia.getByRole("button", save).click();
  const refusal = toast(
    lucia,
    "alert",
    "Maletero: elija qué daño tiene, o borre la nota.",
  );
  await expect(refusal).toBeVisible();
  await owner.goto(correct);
  await expect(running(owner)).toBeVisible();
  await mark(owner, "roof", "Techo", "Golpe");
  await owner.getByRole("button", save).click();
  await expect(owner).toHaveURL(new RegExp(`/app/recepciones/${d.id}(\\?|$)`));
  await lucia.getByRole("button", { name: "Ver cambios" }).click();
  await lucia
    .getByRole("dialog")
    .getByRole("button", { name: `Usar lo de ${t.owner.name}` })
    .click();
  await expect(marked(lucia).getByRole("listitem")).toHaveText([
    /Capó\s*Golpe/,
    /Techo\s*Golpe/,
  ]);
  await expect(refusal).toHaveCount(0);
});

// A received reception's marks, being corrected by Lucía, with the hood dented here and a note on a part with no damage chosen when asked.
async function correcting(browser: Browser, label: string, note?: string) {
  const t = await team(label);
  const d = await draft(t);
  await receiveAsOwner(db, "id = $1", [d.id], {
    set: `damages = '[{"zone":"front","kinds":["scratch"]}]'`,
  });
  const lucia = await as(browser, t.reception);
  const open = async () => {
    await lucia.goto(`/app/recepciones/${d.id}/corregir?paso=5`);
    await expect(running(lucia)).toBeVisible();
    await hears(lucia, ":customers");
    await mark(lucia, "hood", "Capó", "Golpe");
    if (note) await noteAlone(lucia, note);
  };
  const theirs = async (damages: object[]) =>
    expect(
      await written(
        t.owner,
        "UPDATE receptions SET damages = $2 WHERE id = $1 RETURNING id",
        [d.id, JSON.stringify(damages)],
        { "app.shop_id": t.shopId, "app.correcting": "on" },
      ),
    ).toBe(d.id);
  return { t, id: d.id, lucia, open, theirs };
}
const part = (page: Page, name: string) =>
  page.getByRole("group", { name, exact: true });
// Typed in the list before the scripts, with no damage chosen; its refusal opens the list.
async function noteAlone(page: Page, note: string) {
  const field = part(page, "Maletero").getByRole("textbox");
  await page.locator('[name="note_trunk"]').evaluate((f, v) => {
    (f as HTMLInputElement).value = v;
  }, note);
  await page.getByRole("button", CORRECT).click();
  await expect(field).toBeVisible();
  await field.press("End");
  await field.press("!");
  return field;
}
const CORRECT = { name: "Guardar corrección" };
const TRUNK_ALONE = "Maletero: elija qué daño tiene, o borre la nota.";

test("a correction's marks saved the same by someone else: a note without its damage is still unsaved, and leaving asks (DANOS4)", async ({
  browser,
}) => {
  const { lucia, open, theirs } = await correcting(
    browser,
    "mismos",
    "Junto al logo",
  );
  await open();
  const token = lucia.locator('input[name="formToken"]');
  const before = await token.inputValue();
  await theirs([
    { zone: "hood", kinds: ["dent"] },
    { zone: "front", kinds: ["scratch"] },
  ]);
  await expect(token).not.toHaveValue(before);
  // The same marks: nothing to choose between.
  await expect(lucia.getByRole("button", { name: "Ver cambios" })).toHaveCount(
    0,
  );
  await expect(part(lucia, "Maletero").getByRole("textbox")).toHaveValue(
    "Junto al logo!",
  );
  await lucia.getByRole("link", { name: "Cancelar" }).click();
  await expect(
    lucia.getByRole("dialog", { name: /^Tiene cambios sin guardar/ }),
  ).toBeVisible();
  await lucia.getByRole("button", { name: "Seguir editando" }).click();
  await lucia.getByRole("button", CORRECT).click();
  await expect(toast(lucia, "alert", TRUNK_ALONE)).toBeVisible();
});

test("«Guardar lo mío» in a correction with a note without its damage: refused at its part, never dropped (DANOS4)", async ({
  browser,
}) => {
  const { id, lucia, open, theirs } = await correcting(
    browser,
    "suelta",
    "Junto al logo",
  );
  await open();
  await theirs([{ zone: "roof", kinds: ["scratch"] }]);
  await lucia.getByRole("button", { name: "Ver cambios" }).click();
  await lucia
    .getByRole("dialog")
    .getByRole("button", { name: "Guardar lo mío" })
    .click();
  const refusal = toast(lucia, "alert", TRUNK_ALONE);
  await expect(refusal).toBeVisible();
  await expect(part(lucia, "Maletero").getByRole("textbox")).toHaveValue(
    "Junto al logo!",
  );
  expect((await saved(id)).damages).toEqual([
    { zone: "roof", kinds: ["scratch"] },
  ]);
  await part(lucia, "Maletero").getByRole("textbox").fill("");
  await expect(refusal).toHaveCount(0);
  await lucia.getByRole("button", CORRECT).click();
  await expect(lucia).toHaveURL(new RegExp(`/app/recepciones/${id}(\\?|$)`));
  expect((await saved(id)).damages).toEqual([
    { zone: "front", kinds: ["scratch"] },
    { zone: "hood", kinds: ["dent"] },
  ]);
});

// Only a note, on a part with no damage chosen; the other person marks that part, with a note of their own.
const ANAS = [
  { zone: "front", kinds: ["scratch"] },
  { zone: "trunk", kinds: ["dent"], note: "Lo de Ana" },
];
const HERS = "Frente: rayón\nMaletero: golpe (Lo de Ana)";
const NOTED = "Frente: rayón\nMaletero: golpe (Junto al logo)";

test("a correction's lone note over a part the other save marked, with its own note: a choice between the two, never one over the other (DANOS4)", async ({
  browser,
}) => {
  const { id, lucia, theirs } = await correcting(browser, "dosnotas");
  await lucia.goto(`/app/recepciones/${id}/corregir?paso=5`);
  await expect(running(lucia)).toBeVisible();
  await hears(lucia, ":customers");
  await noteAlone(lucia, "Junto al logo");
  await theirs(ANAS);
  await lucia.getByRole("button", { name: "Ver cambios" }).click();
  const dialog = lucia.getByRole("dialog");
  for (const words of [HERS, NOTED.replace("logo", "logo!")])
    await expect(dialog.getByText(words, { exact: true })).toBeVisible();
  await dialog.getByRole("button", { name: "Guardar lo mío" }).click();
  await expect(lucia).toHaveURL(new RegExp(`/app/recepciones/${id}(\\?|$)`));
  expect((await saved(id)).damages).toEqual([
    ANAS[0],
    { ...ANAS[1], note: "Junto al logo!" },
  ]);
});

test("the same without scripts: the page shows the two notes, and saves the one that is left in the form (DANOS4)", async ({
  browser,
}) => {
  const { id, lucia, theirs } = await correcting(browser, "singuion");
  const context = await browser.newContext({
    storageState: await lucia.context().storageState(),
    javaScriptEnabled: false,
  });
  opened.push(context);
  const page = await context.newPage();
  await page.goto(`/app/recepciones/${id}/corregir?paso=5`);
  await page.getByText("Marcar en una lista", { exact: true }).click();
  await part(page, "Maletero").getByRole("textbox").fill("Junto al logo");
  await theirs(ANAS);
  await page.getByRole("button", CORRECT).click();
  for (const words of [HERS, NOTED])
    await expect(page.getByText(words, { exact: true })).toBeVisible();
  expect((await saved(id)).damages).toEqual(ANAS);
  await page.getByRole("button", CORRECT).click();
  await expect(page).toHaveURL(new RegExp(`/app/recepciones/${id}(\\?|$)`));
  expect((await saved(id)).damages[1].note).toBe("Junto al logo");
});

test("a correction with only lone notes, then «Usar lo de …»: their marks and their note, and the note on a part they left alone still there, sent by nobody (DANOS4)", async ({
  browser,
}) => {
  const { t, id, lucia, theirs } = await correcting(browser, "sigue");
  await lucia.goto(`/app/recepciones/${id}/corregir?paso=5`);
  await expect(running(lucia)).toBeVisible();
  await hears(lucia, ":customers");
  const trunk = await noteAlone(lucia, "Junto al logo");
  const roof = part(lucia, "Techo").getByRole("textbox");
  await roof.fill("Mi nota del techo");
  await theirs(ANAS);
  await lucia.getByRole("button", { name: "Ver cambios" }).click();
  await lucia
    .getByRole("dialog")
    .getByRole("button", { name: `Usar lo de ${t.owner.name}` })
    .click();
  await expect(marked(lucia).getByRole("listitem")).toHaveText([
    /Frente\s*Rayón/,
    /Maletero\s*Golpe/,
  ]);
  await expect(trunk).toHaveValue("Lo de Ana");
  await expect(roof).toHaveValue("Mi nota del techo");
  // Only drawn: leaving asks, and nothing is refused before the person sends it.
  await lucia.getByRole("link", { name: "Cancelar" }).click();
  await lucia
    .getByRole("dialog", { name: /^Tiene cambios sin guardar/ })
    .getByRole("button", { name: "Seguir editando" })
    .click();
  const refusal = toast(
    lucia,
    "alert",
    "Techo: elija qué daño tiene, o borre la nota.",
  );
  await expect(refusal).toHaveCount(0);
  await lucia.getByRole("button", CORRECT).click();
  await expect(refusal).toBeVisible();
});

test("a correction's note kept by «Usar lo de …», then cleared: nothing is unsaved, and leaving asks nothing", async ({
  browser,
}) => {
  const { t, id, lucia, theirs } = await correcting(browser, "limpia");
  await lucia.goto(`/app/recepciones/${id}/corregir?paso=5`);
  await expect(running(lucia)).toBeVisible();
  await hears(lucia, ":customers");
  await noteAlone(lucia, "Junto al logo");
  const roof = part(lucia, "Techo").getByRole("textbox");
  await roof.fill("Mi nota del techo");
  await theirs(ANAS);
  await lucia.getByRole("button", { name: "Ver cambios" }).click();
  await lucia
    .getByRole("dialog")
    .getByRole("button", { name: `Usar lo de ${t.owner.name}` })
    .click();
  await expect(roof).toHaveValue("Mi nota del techo");
  const leave = lucia.getByRole("link", { name: "Cancelar" });
  const asks = lucia.getByRole("dialog", {
    name: /^Tiene cambios sin guardar/,
  });
  await leave.click();
  await asks.getByRole("button", { name: "Seguir editando" }).click();
  await roof.fill("");
  await leave.click();
  await expect(lucia).toHaveURL(new RegExp(`/app/recepciones/${id}$`));
  await expect(asks).toHaveCount(0);
});

test("step 8 refused for a step left without its answer: the message goes once someone else answers it, and is not said again before the next try (DANOS4)", async ({
  browser,
}) => {
  const t = await team("pasoocho");
  const d = await draft(t);
  await written(
    t.owner,
    "UPDATE receptions SET damages = '[]', belongings = '[]', photos_none_reason = 'Sin cámara.', step = 7 WHERE id = $1 RETURNING id",
    [d.id],
  );
  const lucia = await as(browser, t.reception);
  // Out from the start: a join replays what came just before the page, and would fetch what this leaves unanswered.
  const live = await channel(lucia);
  await live.cut();
  await lucia.goto(stepUrl(d.id, 8));
  await scripted(lucia);
  const unanswered = () =>
    pastGuard(db, "receptions", ["receptions_guard"], (c) =>
      c.query("UPDATE receptions SET belongings = NULL WHERE id = $1", [d.id]),
    );
  await unanswered();
  await lucia
    .getByText("El cliente revisó y está de acuerdo", { exact: true })
    .click();
  await lucia.getByRole("button", { name: "Recibir", exact: true }).click();
  const message = toast(
    lucia,
    "alert",
    "Primero anote las pertenencias, en el paso 6.",
  );
  await expect(message).toBeVisible();
  await written(
    t.owner,
    "UPDATE receptions SET belongings = '[]' WHERE id = $1 RETURNING id",
    [d.id],
  );
  live.mend();
  await hears(lucia, `:reception:${d.id}`);
  await expect(message).toHaveCount(0);
  await expect(lucia).toHaveURL(stepUrl(d.id, 8));

  // Its reason back, the page says what is missing, and the old refusal stays gone.
  const missing = lucia.getByText("Antes de recibir, complete estos pasos");
  await expect(missing).toHaveCount(0);
  await unanswered();
  await expect(missing).toBeVisible();
  await expect(message).toHaveCount(0);
});

test("«Guardar lo mío» in a correction with a damage of before that the other save took out: its part says so and offers its own, never dropped (DANOS4)", async ({
  browser,
}) => {
  const { id, lucia, open, theirs } = await correcting(browser, "corriendo");
  await markedBefore(db, id, [
    { zone: "windshield", kind: "other", note: "Sin empaque" },
  ]);
  await open();
  await theirs([{ zone: "roof", kinds: ["scratch"] }]);
  await lucia.getByRole("button", { name: "Ver cambios" }).click();
  const dialog = lucia.getByRole("dialog");
  await expect(dialog).toContainText("Parabrisas: otro (Sin empaque)");
  await dialog.getByRole("button", { name: "Guardar lo mío" }).click();
  const refusal = toast(
    lucia,
    "alert",
    "Parabrisas: elija los daños que esta parte ofrece.",
  );
  await expect(refusal).toBeVisible();
  await expect(dialog).toHaveCount(0);
  expect((await saved(id)).damages).toEqual([
    { zone: "roof", kinds: ["scratch"] },
  ]);
  const glass = part(lucia, "Parabrisas");
  await expect(glass.getByRole("checkbox")).toHaveCount(2);
  await expect(glass.getByRole("textbox")).toHaveValue("Sin empaque");
  await glass.locator("label").filter({ hasText: "Quebrado" }).click();
  await expect(refusal).toHaveCount(0);
  await lucia.getByRole("button", CORRECT).click();
  await expect(lucia).toHaveURL(new RegExp(`/app/recepciones/${id}(\\?|$)`));
  expect((await saved(id)).damages).toEqual([
    { zone: "hood", kinds: ["dent"] },
    { zone: "windshield", kinds: ["broken"], note: "Sin empaque" },
  ]);
});

test("a damage of before that the other save took out, refused and answered: a reload brings back the answer, never that damage ticked again (DANOS4)", async ({
  browser,
}) => {
  const t = await team("vuelta");
  const d = await draft(t);
  await markedBefore(db, d.id, [
    { zone: "windshield", kind: "other", note: "Sin empaque" },
  ]);
  const lucia = await as(browser, t.reception);
  await lucia.goto(stepUrl(d.id));
  await expect(running(lucia)).toBeVisible();
  await hears(lucia, `:reception:${d.id}`);
  await mark(lucia, "hood", "Capó", "Golpe");
  await written(
    t.owner,
    `UPDATE receptions SET damages = '[{"zone":"roof","kinds":["scratch"]}]' WHERE id = $1 RETURNING id`,
    [d.id],
  );
  await lucia.getByRole("button", { name: "Ver cambios" }).click();
  await lucia
    .getByRole("dialog")
    .getByRole("button", { name: "Guardar lo mío" })
    .click();
  const glass = lucia.locator('[name^="kind_windshield-"]');
  await expect(glass).toHaveCount(2);
  // Nothing touched since the refusal.
  await drafted(lucia, "base_judged");
  await lucia.reload();
  await expect(running(lucia)).toBeVisible();
  await expect(marked(lucia).getByRole("listitem")).toHaveText([
    /Capó\s*Golpe/,
  ]);
  await expect(glass).toHaveCount(2);
  await mark(lucia, "windshield", "Parabrisas", "Quebrado");
  const mine = [/Capó\s*Golpe/, /Parabrisas\s*Quebrado · Sin empaque/];
  await expect(marked(lucia).getByRole("listitem")).toHaveText(mine);
  await drafted(lucia, JSON.stringify(["kind_windshield-broken", "1", true]));
  await lucia.reload();
  await expect(running(lucia)).toBeVisible();
  await expect(marked(lucia).getByRole("listitem")).toHaveText(mine);
  await lucia.getByRole("button", { name: "Ver cambios" }).click();
  await lucia
    .getByRole("dialog")
    .getByRole("button", { name: "Guardar lo mío" })
    .click();
  await expect(toast(lucia, "status", "Se guardó lo suyo.")).toBeVisible();
  expect((await saved(d.id)).damages).toEqual([
    { zone: "hood", kinds: ["dent"] },
    { zone: "windshield", kinds: ["broken"], note: "Sin empaque" },
  ]);
});

test("a refusal answered with «Usar lo de …», or read in its dialog, is not said again at the other person's next save", async ({
  browser,
}) => {
  const t = await team("una");
  const d = await draft(t);
  const owner = await as(browser, t.owner);
  const lucia = await as(browser, t.reception);
  await lucia.goto(stepUrl(d.id));
  await expect(running(lucia)).toBeVisible();
  await hears(lucia, `:reception:${d.id}`);
  const saves = async (zone: string, name: string) => {
    await owner.goto(stepUrl(d.id));
    await expect(running(owner)).toBeVisible();
    await mark(owner, zone, name, "Golpe");
    await next(owner);
    await expect(owner).toHaveURL(STEP_6);
  };
  const notice = lucia.getByText(
    `${t.owner.name} guardó este paso mientras usted escribía`,
  );
  const dialog = lucia.getByRole("dialog");
  const said = toast(lucia, "alert", CHANGED);

  // Refused, and answered.
  await mark(lucia, "roof", "Techo", "Golpe");
  await saves("hood", "Capó");
  await expect(notice).toBeVisible();
  await next(lucia);
  await dialog
    .getByRole("button", { name: `Usar lo de ${t.owner.name}` })
    .click();
  await expect(marked(lucia).getByRole("listitem")).toHaveText([/Capó/]);
  await expect(said).toHaveCount(0);
  await saves("trunk", "Maletero");
  await expect(marked(lucia).getByRole("listitem")).toHaveText([
    /Capó/,
    /Maletero/,
  ]);
  await expect(said).toHaveCount(0);

  // Refused, its dialog closed, and what was marked taken off.
  await mark(lucia, "front", "Frente", "Golpe");
  await saves("rear", "Parte de atrás");
  await expect(notice).toBeVisible();
  await next(lucia);
  await expect(dialog).toBeVisible();
  await lucia.keyboard.press("Escape");
  await lucia.getByRole("button", { name: "Quitar: Frente" }).click();
  const token = lucia.locator('input[name="formToken"]');
  const before = await token.inputValue();
  await saves("roof", "Techo");
  await expect(token).not.toHaveValue(before);
  // Drawn once the cursor leaves the part it was taken off.
  await lucia.getByRole("button", { name: "Seguir" }).focus();
  await expect(marked(lucia).getByRole("listitem")).toHaveCount(4);
  await expect(said).toHaveCount(0);

  // Refused, its dialog closed, and the other person's save undone.
  await mark(lucia, "front", "Frente", "Golpe");
  await saves("left_front_door", "Puerta delantera izquierda");
  await expect(notice).toBeVisible();
  await next(lucia);
  await expect(dialog).toBeVisible();
  await lucia.keyboard.press("Escape");
  await owner.goto(stepUrl(d.id));
  await owner
    .getByRole("button", { name: "Quitar: Puerta delantera izquierda" })
    .click();
  await next(owner);
  await expect(notice).toHaveCount(0);
  await expect(marked(lucia).getByRole("listitem")).toHaveCount(5);
  await expect(said).toHaveCount(0);
});

test("«Seguir» refused by a save the page had not heard, over one it had, with nothing left typed: said by its toast, until the dialog opens", async ({
  browser,
}) => {
  const t = await team("dos");
  const d = await draft(t);
  await markedBefore(db, d.id, [{ zone: "hood", kind: "dent" }]);
  const lucia = await as(browser, t.reception);
  const live = await channel(lucia);
  await lucia.goto(stepUrl(d.id));
  await expect(running(lucia)).toBeVisible();
  await hears(lucia, `:reception:${d.id}`);
  // Her own other tab: no notice names it, so the toast is all that says it.
  const tab = await as(browser, lucia);
  const saves = async (zone: string, name: string) => {
    await tab.goto(stepUrl(d.id));
    await expect(running(tab)).toBeVisible();
    await mark(tab, zone, name, "Golpe");
    await next(tab);
    await expect(tab).toHaveURL(STEP_6);
  };
  const notice = lucia.getByText(
    "Otra pestaña suya guardó este paso mientras usted escribía",
  );
  const said = toast(lucia, "alert", CHANGED);
  await mark(lucia, "roof", "Techo", "Golpe");
  await saves("trunk", "Maletero");
  await expect(notice).toBeVisible();
  await lucia.getByRole("button", { name: "Quitar: Techo" }).click();
  await live.cut();
  await saves("front", "Frente");
  await next(lucia);
  await expect(marked(lucia).getByRole("listitem")).toHaveCount(3);
  await expect(said).toBeVisible();
  // Something typed over it, and one more save: the dialog says it from then on.
  live.mend();
  await mark(lucia, "roof", "Techo", "Golpe");
  await saves("rear", "Parte de atrás");
  await hears(lucia, `:reception:${d.id}`);
  await expect(notice).toBeVisible();
  await expect(said).toBeVisible();
  await lucia.getByRole("button", { name: "Ver cambios" }).click();
  const dialog = lucia.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(said).toHaveCount(0);
  await dialog.getByRole("button", { name: "Guardar lo mío" }).click();
  await expect(toast(lucia, "status", "Se guardó lo suyo.")).toBeVisible();
  await expect(said).toHaveCount(0);
});

for (const way of ["Guardar lo mío", "Usar lo de …"] as const)
  test(`a save that had no connection, then «${way}»: its toast goes, nothing is left to try again`, async ({
    browser,
  }) => {
    const t = await team("lejos");
    const d = await draft(t);
    const owner = await as(browser, t.owner);
    const lucia = await as(browser, t.reception);
    await lucia.goto(stepUrl(d.id));
    await expect(running(lucia)).toBeVisible();
    await hears(lucia, `:reception:${d.id}`);
    await mark(lucia, "roof", "Techo", "Golpe");
    await owner.goto(stepUrl(d.id));
    await expect(running(owner)).toBeVisible();
    await mark(owner, "hood", "Capó", "Golpe");
    await next(owner);
    await expect(owner).toHaveURL(STEP_6);
    const see = lucia.getByRole("button", { name: "Ver cambios" });
    await expect(see).toBeVisible();
    await lucia.context().setOffline(true);
    await next(lucia);
    const lost = toast(lucia, "alert", /^No hay conexión/);
    await expect(lost).toBeVisible();
    await lucia.context().setOffline(false);
    await see.click();
    const mine = way === "Guardar lo mío";
    await lucia
      .getByRole("dialog")
      .getByRole("button", {
        name: mine ? way : `Usar lo de ${t.owner.name}`,
      })
      .click();
    await expect(marked(lucia).getByRole("listitem")).toHaveText([
      mine ? /Techo/ : /Capó/,
    ]);
    if (mine)
      await expect(toast(lucia, "status", "Se guardó lo suyo.")).toBeVisible();
    await expect(lost).toHaveCount(0);
  });

test("«Seguir» refused because another step was saved: its toast, once closed, stays closed when this step is saved later", async ({
  browser,
}) => {
  const t = await team("otro");
  const d = await draft(t);
  const owner = await as(browser, t.owner);
  const lucia = await as(browser, t.reception);
  const live = await channel(lucia);
  await live.cut();
  await lucia.goto(stepUrl(d.id));
  await expect(running(lucia)).toBeVisible();
  await mark(lucia, "roof", "Techo", "Golpe");
  await owner.goto(stepUrl(d.id, 3));
  await owner.getByRole("textbox").first().fill("Suena al doblar.");
  await next(owner);
  await expect(owner).toHaveURL(/&paso=4$/);
  await next(lucia);
  const said = toast(lucia, "alert", CHANGED);
  await expect(said).toBeVisible();
  await said.getByRole("button", { name: "Cerrar aviso" }).click();
  await expect(said).toHaveCount(0);
  await lucia.getByRole("button", { name: "Quitar: Techo" }).click();
  await lucia.getByRole("button", { name: "Seguir" }).focus();
  live.mend();
  await owner.goto(stepUrl(d.id));
  await expect(running(owner)).toBeVisible();
  await mark(owner, "trunk", "Maletero", "Golpe");
  await next(owner);
  await expect(owner).toHaveURL(STEP_6);
  await hears(lucia, `:reception:${d.id}`);
  await expect(marked(lucia).getByRole("listitem")).toHaveText([/Maletero/]);
  await expect(said).toHaveCount(0);
});
