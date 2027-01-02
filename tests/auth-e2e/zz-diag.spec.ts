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
  const waits = [0, 3, 6, 9, 12, 15, 18, 22, 26, 30, 36, 45];
  for (let n = 0; n < 96; n += 1) {
    const mode = ["fails", "slow"][n % 2];
    const delay = waits[Math.floor(n / 2) % waits.length];
    const c = await browser.newContext({ ...use, storageState: state });
    const page = await c.newPage();
    const t0 = Date.now();
    const log: string[] = [];
    const note = (x: string) => log.push(`${Date.now() - t0} ${x}`);
    page.on("console", (m) => m.text().includes("PostHog") || note(`console ${m.type()} ${m.text().slice(0, 600)}`));
    page.on("pageerror", (e) => note(`pageerror ${e.message.slice(0, 600)}`));
    let answered = () => {};
    const answer = new Promise<void>((r) => (answered = r));
    page.on("request", (r) => r.method() === "POST" && note(`POST ${r.url().slice(21, 80)}`));
    page.on("response", (r) => {
      if (r.request().method() !== "POST" || !r.url().includes("/app/recibir")) return;
      note("answer");
      answered();
    });
    page.on("requestfinished", (r) => r.method() === "POST" && note("finished"));
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
    let seen = 0;
    await page.route(own, async (r) => {
      seen += 1;
      note(`ask ${seen}`);
      if (seen === (mode === "fails" ? 3 : 2)) {
        await nudge(db, t.reception.id);
        await Promise.race([answer, sleep(3000)]);
        await sleep(delay);
      }
      note(`reply ${seen}`);
      if (mode === "slow" && seen >= 2) return r.continue();
      await r.abort();
    });
    await page.goto(stepUrl(d.id));
    const ok = await page
      .waitForFunction(
        (slow) => {
          const live = (el: Element | null) => !!el && Object.keys(el).some((k) => k.startsWith("__reactProps"));
          const said = document.body.innerText.includes("No se pudo cargar el dibujo");
          return live(document.querySelector("main form")) && (slow ? live(document.querySelector("[data-drawing] *")) : said);
        },
        mode === "slow",
        { timeout: 7000 },
      )
      .then(() => true, () => false);
    note(ok ? "good" : "NOT GOOD");
    const dom = await page.evaluate(() => {
      const marks: string[] = [];
      const w = document.createTreeWalker(document.querySelector("main")!, NodeFilter.SHOW_COMMENT);
      while (w.nextNode()) marks.push(w.currentNode.nodeValue ?? "");
      const live = (el: Element | null) => !!el && Object.keys(el).some((k) => k.startsWith("__reactProps"));
      return {
        parts: document.querySelectorAll("[data-part]").length,
        marks: marks.join(" ").slice(0, 200),
        form: live(document.querySelector("main form")),
        drawn: live(document.querySelector("[data-drawing] *")),
        said: document.body.innerText.includes("No se pudo cargar el dibujo"),
      };
    });
    console.log(`DIAG CASE ${ok ? "ok" : "LOST"} ${mode} wait ${delay} asks ${seen} ${JSON.stringify(dom)}`);
    if (!ok) console.log(log.map((l) => `DIAG   ${l}`).join("\n"));
    await c.close();
  }
});
