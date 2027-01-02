// @ts-nocheck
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
import { hears, nudge, presence } from "../support/live";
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

test("OLD a drawing that fails as a live fetch is answered leaves the step with its scripts: it says so, and the list marks (F3-B)", async ({
  browser,
}) => {
  const t = await team("cruzado");
  const d = await draft(t, "suv");
  const first = await as(browser, t.reception);
  const page = await as(browser, first);
  const own = await fileOf(first, "suv", stepUrl(d.id));
  const answered = page.waitForEvent(
    "requestfinished",
    (r) => r.method() === "POST" && r.url().includes("/app/recibir"),
  );
  // The preload, the scripts' try and their second one, which waits for the live fetch.
  let asked = 0;
  await page.route(own, async (r) => {
    asked += 1;
    console.log("ASKED", asked, r.request().resourceType(), Date.now() % 1e6);
    if (asked === 3) {
      await nudge(db, t.reception.id);
      await answered;
    }
    await r.abort();
  });
  await page.goto(stepUrl(d.id));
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
  await expect(marked(page).getByRole("listitem")).toHaveText([/Capó\s*Golpe/]);
});
