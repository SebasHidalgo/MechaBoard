import type { BrowserContext, Page } from "@playwright/test";
import { signIn } from "../support/auth";
import { EDIT_FORMS, running, type EditForm } from "../support/edit-forms";
import { shopDb, type Team } from "../support/team";
import { expect, test } from "../support/test";
import { toast } from "../support/toasts";
import { mobile, plateOf } from "../support/unique";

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
    const field = f.field(page);
    await field.fill(f.mine);
    await it.theirs();
    const notice = page.getByRole("status").filter({ hasText: f.title(t) });
    await expect(notice).toBeVisible();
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

test("«Cambiar dueño»: the owner changed while choosing the new one is said, the choice as it was", async ({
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
  await page.goto(`/app/vehiculos/${car}/dueno?dueno=${ana}`);
  await running(page);
  await db.written(
    t.owner,
    "UPDATE vehicles SET customer_id = $2 WHERE id = $1 RETURNING id",
    [car, beto],
  );
  const notice = page
    .getByRole("status")
    .filter({ hasText: "El dueño cambió mientras usted elegía" });
  await expect(notice).toContainText("Ahora es de Beto Ñ Otro");
  await expect(page.getByText("Ana Ñ Nueva")).toBeVisible();
  await notice.getByRole("button", { name: "Ver cambios" }).click();
  await expect(
    page.getByRole("dialog", { name: "El dueño cambió mientras usted elegía" }),
  ).toContainText("Beto Ñ Otro");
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
