import type { Browser, BrowserContext, Page } from "@playwright/test";
import { signIn } from "../support/auth";
import { EDIT_FORMS, running, type EditForm } from "../support/edit-forms";
import { withoutLive } from "../support/live";
import { shopDb, type Team } from "../support/team";
import { expect, test } from "../support/test";
import { plateOf } from "../support/unique";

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
