import type { Browser, BrowserContext, Page } from "@playwright/test";
import pg from "pg";
import { signIn } from "../support/auth";
import {
  arranged,
  drawn,
  marked,
  next,
  running,
  stepUrl,
  SUMMARY,
  tap,
  type Person,
} from "../support/damages";
import { expect, test } from "../support/test";
import { toast } from "../support/toasts";

// Step 5 shared by two people (F2-G; docs/realtime.md): a mark made on one phone reaches the other, and two saves at once ask.
const db = new pg.Pool({ connectionString: process.env.DIRECT_URL });
test.afterAll(() => db.end());
const { team, draft, saved } = arranged(db);

const PHONE = { width: 390, height: 844 };
// Each person in a context of their own, closed after the test, pass or fail.
const opened: BrowserContext[] = [];
test.afterEach(async () => {
  await Promise.all(opened.splice(0).map((c) => c.close()));
});
async function as(browser: Browser, who: Person) {
  const context = await browser.newContext({ viewport: PHONE });
  opened.push(context);
  const page = await context.newPage();
  await signIn(page, who.email);
  return page;
}
// A zone marked through its sheet.
async function mark(page: Page, zone: string, name: string, kind: string) {
  await tap(page, zone);
  const sheet = page.getByRole("dialog", { name });
  await sheet.getByRole("button", { name: kind }).click();
  await sheet.getByRole("button", { name: "Listo" }).click();
  await expect(sheet).toBeHidden();
}

test("two phones on the damages' step: a mark made on one appears on the other; an editor left open is never drawn over, and «Ver cambios» compares", async ({
  browser,
}) => {
  test.setTimeout(240_000);
  const t = await team("vivo");
  const d = await draft(t, "suv");
  const owner = await as(browser, t.owner);
  const lucia = await as(browser, t.reception);
  await owner.goto(stepUrl(d.id));
  await lucia.goto(stepUrl(d.id));
  await expect(running(owner)).toBeVisible();
  await expect(owner.locator("[data-presence]")).toHaveText(
    `${t.reception.name} también está en esta recepción, en el paso 5, Daños visibles.`,
  );

  // Nothing unsaved on the owner's side: the drawing gets the mark, and says who made it.
  await mark(lucia, "hood", "Capó", "Golpe");
  await next(lucia);
  await expect(lucia).toHaveURL(SUMMARY);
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
  await mark(lucia, "tailgate", "Compuerta", "Quebrado");
  // Each render of the step carries a new token: the owner's page has it once her save reached it.
  const token = owner.locator('input[name="formToken"]');
  const before = await token.inputValue();
  await next(lucia);
  await expect(lucia).toHaveURL(SUMMARY);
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
  await expect(dialog).toContainText("Compuerta: quebrado");
  await expect(dialog).toContainText("Techo: rayón");
  await dialog.getByRole("button", { name: "Guardar lo mío" }).click();
  await expect(toast(owner, "status", "Se guardó lo suyo.")).toBeVisible();
  expect(await saved(d.id)).toMatchObject({
    damage_drawing: "suv",
    damages: [
      { zone: "hood", kind: "dent" },
      { zone: "roof", kind: "scratch" },
    ],
    updated_by: t.owner.id,
  });
  const { rows } = await db.query(
    "SELECT actor_id, detail FROM customer_events WHERE vehicle_id = $1 AND action = 'reception.replaced'",
    [d.vehicle],
  );
  expect(rows).toEqual([{ actor_id: t.owner.id, detail: "damages" }]);
});

test("both save the damages at once, on phones: the dialog, and «Usar lo de …» draws theirs", async ({
  browser,
}) => {
  test.setTimeout(240_000);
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
  await expect(lucia).toHaveURL(SUMMARY);
  await mark(owner, "hood", "Capó", "Rayón");
  await next(owner);
  const dialog = owner.getByRole("dialog");
  await expect(dialog).toContainText(
    `${t.reception.name} guardó este paso mientras usted escribía`,
  );
  await expect(dialog).toContainText("Maletero: golpe");
  await expect(dialog).toContainText("Capó: rayón");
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
    damages: [{ zone: "trunk", kind: "dent" }],
    updated_by: t.reception.id,
  });
});
