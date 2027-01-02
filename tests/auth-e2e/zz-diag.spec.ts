import type { Page } from "@playwright/test";
import pg from "pg";
import { signIn } from "../support/auth";
import { arranged, chipOf, hoodOf, stepUrl } from "../support/diag";
import { fileOf } from "../support/drawing-files";
import { receiveAsOwner } from "../support/received";
import { expect, test } from "../support/test";

const db = new pg.Pool({ connectionString: process.env.DIRECT_URL });
test.afterAll(() => db.end());
const arrange = arranged(db);

const say = (...a: unknown[]) => console.log("DIAG", ...a);
type Ev = Record<string, unknown>;
async function spy(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __ev: Record<string, unknown>[] };
    w.__ev = [];
    const at = (e: EventTarget | null) => {
      if (!(e instanceof Element)) return String(e);
      const r = e.getBoundingClientRect();
      return `${e.tagName}${e.getAttribute("type") ? `[${e.getAttribute("type")}]` : ""}:${(e.textContent ?? "").slice(0, 18)}@${Math.round(r.top)}+${Math.round(r.height)}${e.getAttribute("aria-disabled") ? "!held" : ""}`;
    };
    const put = (x: Record<string, unknown>) =>
      w.__ev.push({ t: Math.round(performance.now()), ...x });
    for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup", "pointercancel", "click", "submit", "focusin", "focusout", "input", "change"])
      window.addEventListener(
        type,
        (e) => {
          const m = e as MouseEvent;
          put({ e: type, at: at(e.target), y: m.clientY, sy: Math.round(scrollY), vh: innerHeight, pb: document.body?.style.paddingBottom });
          if (type === "click" || type === "submit")
            queueMicrotask(() => setTimeout(() => put({ e: `${type}-after`, prevented: e.defaultPrevented }), 0));
        },
        true,
      );
    for (const type of ["scroll", "resize"])
      window.addEventListener(type, () => put({ e: type, sy: Math.round(scrollY), vw: innerWidth, h: document.documentElement.scrollHeight }), true);
    const f = window.fetch;
    window.fetch = async (...a) => {
      const u = String(a[0] instanceof Request ? a[0].url : a[0]);
      const m = (a[1]?.method ?? "GET") as string;
      const b = a[1]?.body instanceof FormData ? [...a[1].body.keys()].length : typeof a[1]?.body;
      if (u.includes("/senal")) return f(...a);
      put({ e: "fetch", u: u.slice(-60), m, b });
      try {
        const r = await f(...a);
        put({ e: "fetched", u: u.slice(-60), m, s: r.status });
        return r;
      } catch (x) {
        put({ e: "fetch-failed", u: u.slice(-60), m, x: String(x) });
        throw x;
      }
    };
    const boxes = () => {
      const b = [...document.querySelectorAll("button[type=submit]")].find((x) => x.textContent === "Entregar" || x.textContent === "Entregando…");
      return b ? at(b) : null;
    };
    let was = "";
    new MutationObserver(() => {
      const now = `${boxes()} toasts=${document.querySelectorAll("[data-toaster] > *").length} pb=${document.body?.style.paddingBottom} top=${(document.querySelector("[data-toaster]") as HTMLElement | null)?.style.top}`;
      if (now !== was) put({ e: "dom", now });
      was = now;
    }).observe(document, { subtree: true, childList: true, attributes: true });
  });
}
const dump = async (page: Page, what: string) => {
  const ev = (await page.evaluate(() => (window as unknown as { __ev: Ev[] }).__ev).catch(() => [])) as Ev[];
  say(what, "url", page.url());
  for (const e of ev.slice(-90)) say(JSON.stringify(e));
};

for (const wide of [true, false])
  test(`entregar ${wide ? "after every width" : "at once"}`, async ({ browser }) => {
    test.setTimeout(150_000);
    const t = await arrange.team("diag");
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    await spy(page);
    await signIn(page, t.reception.email);
    for (let i = 0; i < 8; i++) {
      const d = await arrange.draft(t);
      await receiveAsOwner(db, "id = $1", [d.id], { set: "damages = '[]'" });
      const { rows } = await db.query<{ id: string }>("SELECT id FROM work_orders WHERE reception_id = $1", [d.id]);
      const at = `/app/ordenes/${rows[0].id}`;
      await page.goto(at);
      const next = page.getByRole("region", { name: "Qué sigue" });
      for (const name of ["Empezar diagnóstico", "Terminar diagnóstico", "Empezar reparación", "Dejar lista"])
        await next.getByRole("button", { name, exact: true }).click();
      await expect(next).toContainText("Listo: falta que vengan por el vehículo");
      await next.getByRole("link", { name: "Entregar", exact: true }).click();
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("Entregar el vehículo");
      if (wide) {
        for (const width of [360, 390, 768, 1440]) {
          await page.setViewportSize({ width, height: 900 });
          await page.evaluate(() => document.documentElement.scrollWidth);
        }
        await page.setViewportSize({ width: 390, height: 844 });
      }
      await chipOf(page, "Dora Ñ Daños").click();
      await expect(page.getByRole("radio", { name: "Dora Ñ Daños" })).toBeChecked();
      await page.getByRole("button", { name: "Entregar", exact: true }).click();
      const ok = await expect(page).toHaveURL(new RegExp(`${at}$`), { timeout: 8000 }).then(() => true, () => false);
      if (!ok) {
        await dump(page, `ENTREGAR-STUCK wide=${wide} i=${i}`);
        throw new Error("stuck");
      }
    }
  });

test("drawing aborted", async ({ browser }) => {
  test.setTimeout(150_000);
  const t = await arrange.team("diagd");
  const d = await arrange.draft(t, "suv");
  const c0 = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const p0 = await c0.newPage();
  await signIn(p0, t.reception.email);
  const state = await c0.storageState();
  const own = await fileOf(p0, "suv", stepUrl(d.id));
  for (let i = 0; i < 8; i++) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, storageState: state });
    const page = await context.newPage();
    const log: string[] = [];
    const t0 = Date.now();
    const put = (x: string) => log.push(`${Date.now() - t0} ${x}`);
    await page.addInitScript(() => {
      const w = window as unknown as { __ev: unknown[] };
      w.__ev = [];
      document.addEventListener("error", (e) => w.__ev.push([Math.round(performance.now()), "error", (e.target as HTMLElement).tagName, (e.target as HTMLScriptElement).src || (e.target as HTMLLinkElement).href]), true);
      document.addEventListener("load", (e) => w.__ev.push([Math.round(performance.now()), "load", (e.target as HTMLElement).tagName, ((e.target as HTMLScriptElement).src || (e.target as HTMLLinkElement).href || "").slice(-30)]), true);
      new MutationObserver((rs) => {
        for (const r of rs) for (const n of r.addedNodes) if (n instanceof HTMLScriptElement && n.src) w.__ev.push([Math.round(performance.now()), "added", n.src.slice(-30)]);
      }).observe(document, { childList: true, subtree: true });
    });
    page.on("console", (m) => put(`console ${m.type()} ${m.text().slice(0, 300)}`));
    page.on("pageerror", (e) => put(`pageerror ${String(e).slice(0, 300)}`));
    page.on("request", (r) => own(new URL(r.url())) && put(`request ${r.resourceType()} ${r.url()}`));
    page.on("requestfinished", (r) => own(new URL(r.url())) && put(`finished ${r.url()}`));
    page.on("requestfailed", (r) => own(new URL(r.url())) && put(`failed ${r.failure()?.errorText}`));
    await page.route(own, (r) => {
      put(`route ${r.request().resourceType()}`);
      return r.abort();
    });
    await page.goto(stepUrl(d.id));
    put("goto");
    const ok = await hoodOf(page).then(() => true, () => false);
    if (!ok || i === 0) {
      say(ok ? "DRAWING-OK" : "DRAWING-STUCK", i);
      for (const l of log) say(l);
      say(await page.evaluate(() => JSON.stringify((window as unknown as { __ev: unknown[] }).__ev.slice(-60))));
      say(await page.evaluate(() => `parts=${document.querySelectorAll("[data-part]").length} svg=${document.querySelectorAll("svg [data-zone]").length} details=${document.querySelector("details")?.open} text=${document.body.innerText.includes("No se pudo cargar")} ready=${document.readyState} hiddenTpl=${document.querySelectorAll("template[id]").length}`));
      if (!ok) throw new Error("drawing stuck");
    }
    await context.close();
  }
});
