import type { Browser, Page } from "@playwright/test";
import pg from "pg";
import { ERROR_COPY } from "../../src/lib/error-copy";
import { signIn } from "../support/auth";
import { arranged } from "../support/damages";
import { EDIT_FORMS, running } from "../support/edit-forms";
import { lineTo } from "../support/line";
import { hears, nudge } from "../support/live";
import { ordersOf } from "../support/orders";
import { shopDb } from "../support/team";
import { expect, test } from "../support/test";

// A connection lost halfway through a live fetch's answer (docs/realtime.md, "An answer cut short"): the screen stays, and catches up by itself.
const db = new pg.Pool({ connectionString: process.env.DIRECT_URL });
const forms = shopDb();
test.afterAll(() => Promise.all([db.end(), forms.db.end()]));
const { team, written } = arranged(db);
const orders = ordersOf(db, written);

let line: Awaited<ReturnType<typeof lineTo>>;
test.beforeEach(async ({ baseURL }) => {
  line = await lineTo(baseURL!);
});
test.afterEach(() => line.close());

async function as(browser: Browser, email: string) {
  const page = await (
    await browser.newContext({
      ...test.info().project.use,
      baseURL: line.url,
    })
  ).newPage();
  await signIn(page, email);
  return page;
}
// The error page shown, or what React says as it goes to draw it: a page being left may not live to show it.
function errorPages(page: Page) {
  const said: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error" && /page\.error|^TypeError/.test(m.text()))
      said.push(m.text());
  });
  return said;
}
const sameDocument = (page: Page) =>
  page.evaluate(() => "__same" in window && window.__same === true);
const marked = (page: Page) =>
  page.evaluate(() => {
    Object.assign(window, { __same: true });
  });

test("the board keeps what it showed, says it may be behind, and catches up once the connection is back", async ({
  browser,
}) => {
  const t = await team("corte");
  const o = await orders.open(t);
  const page = await as(browser, t.owner.email);
  const errors = errorPages(page);
  await page.goto("/app");
  const inColumn = (state: string) =>
    page.locator(`[data-column="${state}"] [data-order="${o.id}"]`);
  await expect(inColumn("recibido")).toBeVisible();
  await hears(page, ":customers");
  await marked(page);

  const cut = line.set("half");
  await orders.move(t, o.id, "diagnostico");
  await cut;
  const behind = page.getByText("La pizarra puede no estar al día");
  await expect(behind).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(ERROR_COPY.title)).toHaveCount(0);
  await expect(inColumn("recibido")).toBeVisible();

  void line.set("whole");
  await expect(inColumn("diagnostico")).toBeVisible({ timeout: 30_000 });
  await expect(behind).toHaveCount(0);
  expect(await sameDocument(page)).toBe(true);
  expect(errors).toEqual([]);
});

test("a form keeps what was being written, and then says what someone else saved meanwhile", async ({
  browser,
}) => {
  const t = await forms.team("corte-f");
  const f = EDIT_FORMS[0];
  const it = await f.arrange(forms, t);
  const page = await as(browser, t[f.me].email);
  const errors = errorPages(page);
  await page.goto(it.href);
  await running(page);
  await hears(page, f.topic(t));
  await marked(page);
  await f.field(page).fill(f.mine);

  const cut = line.set("half");
  await it.theirs();
  await cut;
  // Long enough for the answer's half to be drawn, had it been taken.
  await page.waitForTimeout(1000);
  await expect(f.field(page)).toHaveValue(f.mine);
  await expect(f.field(page)).toBeFocused();

  void line.set("whole");
  await expect(
    page.getByRole("status").filter({ hasText: f.title(t) }),
  ).toBeVisible({ timeout: 30_000 });
  await expect(f.field(page)).toHaveValue(f.mine);
  expect(await sameDocument(page)).toBe(true);
  expect(errors).toEqual([]);
});

test("a save pressed while a live fetch has gone silent goes out once that one is given up", async ({
  browser,
}) => {
  const t = await forms.team("corte-g");
  const f = EDIT_FORMS[0];
  const it = await f.arrange(forms, t);
  const page = await as(browser, t[f.me].email);
  await page.goto(it.href);
  await running(page);
  await hears(page, f.topic(t));
  await f.field(page).fill(f.mine);

  const silent = line.set("held");
  await nudge(forms.db, t[f.me].id);
  await silent;
  await page.getByRole("button", { name: f.save, exact: true }).click();
  await page.waitForTimeout(3000);
  expect(await it.now()).not.toMatchObject({ notes: f.mine });
  await expect
    .poll(it.now, { timeout: 40_000 })
    .toMatchObject({ notes: f.mine });
});

test("changing shop and signing out halfway through a live fetch's answer never show the error page", async ({
  browser,
}) => {
  const t = await team("corte-uno");
  const other = await team("corte-dos");
  const page = await as(browser, t.owner.email);
  await db.query(
    "INSERT INTO memberships (shop_id, profile_id, role) VALUES ($1, $2, 'admin')",
    [other.shopId, t.owner.id],
  );
  const errors = errorPages(page);
  await page.goto("/app");
  const halfway = async () => {
    await hears(page, ":customers");
    const held = line.set("held");
    await nudge(db, t.owner.id);
    await held;
    // The page has read that half.
    await page.waitForTimeout(300);
  };

  await hears(page, ":customers");
  await page.getByRole("button", { name: /Cambiar de taller/ }).click();
  await halfway();
  await page.getByRole("button", { name: /Taller Ñ corte-dos/ }).click();
  await expect(
    page.getByRole("button", { name: /^Taller: Taller Ñ corte-dos/ }),
  ).toBeVisible();

  void line.set("whole");
  await page.reload();
  await page.getByLabel(`Su cuenta: ${t.owner.name}`).click();
  await halfway();
  await page.getByRole("button", { name: "Cerrar sesión" }).click();
  await expect(page).toHaveURL(/\/entrar$/);
  expect(errors).toEqual([]);
});
