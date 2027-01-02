import pg from "pg";
import { signIn } from "../support/auth";
import { arranged, stepUrl } from "../support/damages";
import { fileOf } from "../support/drawing-files";
import { nudge } from "../support/live";
import { test } from "../support/test";

const db = new pg.Pool({ connectionString: process.env.DIRECT_URL });
test.afterAll(() => db.end());
const { team, draft } = arranged(db);

test("drawing sweep", async ({ browser }) => {
  test.setTimeout(600_000);
  const t = await team("barrido");
  const d = await draft(t, "suv");
  const use = test.info().project.use;
  const context = await browser.newContext(use);
  const first = await context.newPage();
  await signIn(first, t.reception.email);
  const state = await context.storageState();
  const own = await fileOf(first, "suv", stepUrl(d.id));
  for (let n = 0; n < 60; n += 1) {
    const mode = n % 3;
    const delay = Math.floor(n / 3) * 40;
    const c = await browser.newContext({ ...use, storageState: state });
    const page = await c.newPage();
    const t0 = Date.now();
    const log: string[] = [];
    const note = (x: string) => log.push(`${Date.now() - t0} ${x}`);
    page.on("console", (m) => m.text().includes("PostHog") || note(`console ${m.type()} ${m.text().slice(0, 400)}`));
    page.on("request", (r) => r.method() === "POST" && note(`POST ${r.url().slice(21, 80)}`));
    page.on("response", (r) => r.request().method() === "POST" && note(`answer ${r.status()}`));
    page.on("requestfinished", (r) => r.method() === "POST" && note(`finished`));
    let seen = 0;
    await page.route(own, async (r) => {
      seen += 1;
      note(`abort ${seen}`);
      // 1: nothing else; 0: a live fetch at some point after the preload; 2: two of them.
      if (seen === 1 && mode !== 1)
        setTimeout(() => void nudge(db, t.reception.id).then(() => note("nudged")), delay);
      if (seen === 2 && mode === 2)
        setTimeout(() => void nudge(db, t.reception.id).then(() => note("nudged")), delay);
      await r.abort();
    });
    await page.goto(stepUrl(d.id));
    const ok = await page
      .getByText("No se pudo cargar el dibujo. Marque los daños en la lista.")
      .waitFor({ timeout: 6000 })
      .then(() => true, () => false);
    note(ok ? "said" : "NOT SAID");
    const dom = await page.evaluate(() => {
      const marks: string[] = [];
      const w = document.createTreeWalker(document.querySelector("main")!, NodeFilter.SHOW_COMMENT);
      while (w.nextNode()) marks.push(w.currentNode.nodeValue ?? "");
      const live = (el: Element | null) => !!el && Object.keys(el).some((k) => k.startsWith("__reactProps"));
      return {
        parts: document.querySelectorAll("[data-part]").length,
        drawing: document.querySelectorAll("[data-drawing]").length,
        open: (document.querySelector("main details") as HTMLDetailsElement)?.open,
        marks: marks.join(" ").slice(0, 200),
        form: live(document.querySelector("main form")),
        part: live(document.querySelector("[data-part]")),
        main: document.querySelector("main")!.innerText.slice(0, 200).replace(/\n/g, "|"),
      };
    });
    console.log(`DIAG SWEEP ${ok ? "ok" : "LOST"} mode ${mode} delay ${delay} aborts ${seen} ${JSON.stringify(dom)}`);
    if (!ok) console.log(log.map((l) => `DIAG   ${l}`).join("\n"));
    await c.close();
  }
});
