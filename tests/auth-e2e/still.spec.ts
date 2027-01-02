import type { Page } from "@playwright/test";
import pg from "pg";
import {
  codes,
  createAccount,
  latestCode,
  named,
  shopInvitationLink,
  signIn,
  signUp,
} from "../support/auth";
import { madeAdmin } from "../support/admin";
import { arranged, stepUrl, type Team } from "../support/damages";
import { codeField, codeMails, linkCode, linked } from "../support/link-code";
import { ordersOf } from "../support/orders";
import { receiveAsOwner } from "../support/received";
import { expect, test } from "../support/test";
import { choose } from "../support/select";
import { mobile, plateOf, stamp } from "../support/unique";

// The scripts arriving move nothing (docs/forms.md, "Before the scripts"; F2-J5): each screen drawn with them held, then let in, every element still where it was.
const NO_SCRIPTS = "**/_next/static/chunks/**/*.js";
const db = new pg.Pool({ connectionString: process.env.DIRECT_URL });
// Taken out after: Administración's list is every test's.
const misses: string[] = [];
test.afterAll(async () => {
  await db.query("DELETE FROM vehicle_catalog_misses WHERE key = ANY ($1)", [
    misses,
  ]);
  await db.end();
});
const arrange = arranged(db);
const { team, written, draft } = arrange;

declare global {
  interface Window {
    drawn?: [Element, DOMRect][];
  }
}

/** What moved or changed size as the scripts took the page over, or nothing. */
async function moved(page: Page, path: string) {
  let release = () => {};
  const held = new Promise<void>((r) => (release = r));
  const hold = async (r: { continue(): Promise<void> }) => (
    await held,
    await r.continue().catch(() => {})
  );
  await page.route(NO_SCRIPTS, hold);
  await page.goto(path, { waitUntil: "commit" });
  // The whole document in, streamed parts and stylesheets too, before anything asks for its layout: earlier, a size is not the page's yet, and WebKit animates from it.
  await page.waitForFunction(
    () =>
      document.readyState !== "loading" &&
      document.querySelector("main h1") &&
      !document.querySelector("main template[id^='B:']") &&
      [
        ...document.querySelectorAll<HTMLLinkElement>("link[rel=stylesheet]"),
      ].every((l) => l.sheet),
  );
  await expect(
    page.locator("main h1").filter({ visible: true }).first(),
    path,
  ).toBeVisible();
  // Every face too, so only the scripts are left.
  await page.evaluate(async () => {
    await Promise.all([...document.fonts].map((f) => f.load().catch(() => {})));
    scrollTo(0, 0);
    window.drawn = [...document.querySelectorAll("main *")]
      .filter((e) => e.checkVisibility() && !e.closest("svg"))
      .map((e) => [e, e.getBoundingClientRect()]);
  });
  release();
  await page.waitForFunction(() =>
    [...document.querySelectorAll("main *")].some((e) =>
      Object.keys(e).some((k) => k.startsWith("__reactFiber")),
    ),
  );
  await page.waitForLoadState("load");
  // Two frames: what a layout effect or the first store read changes is painted.
  const after = await page.evaluate(async () => {
    await new Promise((r) =>
      requestAnimationFrame(() => requestAnimationFrame(r)),
    );
    const found = window
      .drawn!.filter(([e]) => e.isConnected && e.checkVisibility())
      .flatMap(([e, was]) => {
        const now = e.getBoundingClientRect();
        const by = {
          top: Math.round(now.top + scrollY - was.top),
          left: Math.round(now.left - was.left),
          width: Math.round(now.width - was.width),
          height: Math.round(now.height - was.height),
        };
        return Object.values(by).some((d) => Math.abs(d) > 1)
          ? [{ e, by }]
          : [];
      });
    // Said by its cause: what changed size holding nothing else that did; else the first that moved.
    const sized = found.filter(({ by }) => by.width || by.height);
    const causes = sized.filter(
      ({ e }) => !sized.some((o) => o.e !== e && e.contains(o.e)),
    );
    return (causes.length ? causes : found.slice(0, 1)).map(
      ({ e, by }) =>
        `${e.tagName.toLowerCase()} «${(e.textContent ?? "").trim().slice(0, 40)}» ${JSON.stringify(by)} (${found.length} moved)`,
    );
  });
  await page.unroute(NO_SCRIPTS, hold);
  return after;
}

async function shop(t: Team) {
  const customer = await written(
    t.owner,
    `INSERT INTO customers (shop_id, kind, name, phone) VALUES ($1, 'person', 'Iris Ñ Quieta', $2) RETURNING id`,
    [t.shopId, `+506${mobile()}`],
  );
  const vehicle = await written(
    t.owner,
    "INSERT INTO vehicles (shop_id, customer_id, plate, type) VALUES ($1, $2, $3, 'automobile') RETURNING id",
    [t.shopId, customer, plateOf("DÑ")],
  );
  return { customer, vehicle };
}

const estimate = (t: Team, id: string) =>
  db.query(
    `WITH who AS (SELECT set_config('app.profile_id', $2, true), set_config('app.shop_id', $3, true), set_config('app.estimating', 'on', true))
     UPDATE receptions SET promised_at = now() + interval '2 days' FROM who WHERE id = $1`,
    [id, t.owner.id, t.shopId],
  );

for (const width of [390, 1440]) {
  const still = async (page: Page, paths: string[]) => {
    const found: Record<string, string[]> = {};
    for (const path of paths) {
      const m = await moved(page, path);
      if (m.length) found[path] = m;
    }
    expect(found).toEqual({});
  };
  test.describe(`at ${width} px`, () => {
    test.use({ viewport: { width, height: 844 } });
    test.setTimeout(120_000);

    test("signing in, the shop's pages and its settings", async ({ page }) => {
      const t = await team(`quieto-a${width}`);
      const order = await ordersOf(db, written).open(t, { to: t.mechanic });
      await still(page, ["/entrar"]);
      await signIn(page, t.owner.email);
      await still(page, [
        "/app",
        // By mechanic, whose button goes as the scripts come (F3-C).
        `/app?ver=mecanico&mecanico=${t.mechanic.id}`,
        `${order.at}/asignar`,
        order.at,
        "/app/ajustes",
        "/app/ajustes/equipo",
        "/app/ajustes/equipo/historial",
        "/app/perfil",
      ]);
    });

    test("the sign-in's code, and opening a shop: the invitation, the name, the shop's details", async ({
      page,
    }) => {
      const known = `quieto-n${width}.${stamp()}@mechaboard.test`;
      await createAccount(known);
      await named(known, "Iris Ñ Quieta");
      await page.goto("/entrar");
      await page.getByLabel("Correo").fill(known);
      await page.getByRole("button", { name: "Enviarme un código" }).click();
      await expect(page).toHaveURL(/\/entrar\/codigo/);
      await still(page, ["/entrar/codigo", "/registro"]);

      const email = `quieto-s${width}.${stamp()}@mechaboard.test`;
      const path = await shopInvitationLink(email);
      await still(page, [path]);
      const seen = (await codes(email)).length;
      await page.getByRole("button", { name: "Enviarme un código" }).click();
      await page
        .getByLabel("Código")
        .filter({ visible: true })
        .fill(await latestCode(email, seen));
      await expect(page).toHaveURL(/\/registro\//, { timeout: 15_000 });
      const name = page.locator('input[name="name"]');
      await expect(name).toBeVisible();
      await still(page, [path]);
      await name.fill("Iris Ñ Nueva");
      await page.getByRole("button", { name: "Seguir" }).click();
      await expect(page.getByLabel("Nombre del taller")).toBeVisible();
      await still(page, [path]);
    });

    test("the customer's link: before the code, with it asked, and open", async ({
      page,
    }) => {
      const { path, email } = await linked(
        arrange,
        await team(`quieto-l${width}`),
      );
      await still(page, [path]);
      const seen = await codeMails(email);
      await page.getByRole("button", { name: "Enviarme el código" }).click();
      await expect(codeField(page)).toBeVisible();
      const code = await linkCode(email, seen);
      await still(page, [path]);
      await codeField(page).fill(code);
      await expect(
        page.getByRole("heading", { level: 1, name: "Recibimos su vehículo" }),
      ).toBeVisible();
      await still(page, [path]);
    });

    test("Administración", async ({ page }) => {
      const email = `quieto-p${width}.${stamp()}@mechaboard.test`;
      await signUp(page, email, "Guillermo Ñ");
      await still(page, ["/sin-taller"]);
      await madeAdmin(page, db, email);
      await page.goto("/admin/catalogo/nombres");
      await expect(page).toHaveURL(/\?marca=/);
      const names = new URL(page.url());
      const typed = `Quieta ${stamp()}`;
      misses.push(typed);
      const { rows } = await db.query<{ entry: string }>(
        `INSERT INTO vehicle_catalog_misses (key, type, make_other, model_other)
         VALUES ($1, 'suv', $1, 'Uno')
         RETURNING md5(concat_ws('|', 'suv', '', app.catalog_key(make_other), app.catalog_key(model_other)))::uuid AS entry`,
        [typed],
      );
      await still(page, [
        "/admin",
        "/admin/invitar",
        "/admin/invitaciones",
        "/admin/talleres",
        "/admin/registro",
        "/admin/registro/catalogo",
        "/admin/catalogo",
        `/admin/catalogo/${rows[0].entry}`,
        `${names.pathname}${names.search}`,
        "/admin/catalogo/decididos",
        "/admin/seguridad",
      ]);
    });

    test("customers and vehicles", async ({ page }) => {
      const t = await team(`quieto-c${width}`);
      const { customer, vehicle } = await shop(t);
      const { customer: other } = await shop(t);
      const { customer: other2 } = await shop(t);
      const free = await written(
        t.owner,
        "INSERT INTO vehicles (shop_id, customer_id, plate, type, make_other, model_other) VALUES ($1, $2, $3, 'automobile', 'Marca Ñ', 'Uno') RETURNING id",
        [t.shopId, customer, plateOf("DÑ")],
      );
      await signIn(page, t.owner.email);
      await still(page, [
        // Its make and its model written with «Otra» (F2-L).
        `/app/vehiculos/${free}/editar`,
        "/app/clientes",
        "/app/clientes/nuevo",
        `/app/clientes/${customer}`,
        `/app/clientes/${customer}/editar`,
        `/app/clientes/${customer}/vehiculos/nuevo`,
        `/app/vehiculos/${vehicle}`,
        `/app/vehiculos/${vehicle}/editar`,
        `/app/vehiculos/${vehicle}/dueno`,
        `/app/vehiculos/${vehicle}/dueno?q=Iris`,
        `/app/vehiculos/${vehicle}/dueno?nuevo=1`,
        // Someone passed it on since this choice: the notice, with its button (F2-L).
        `/app/vehiculos/${vehicle}/dueno?dueno=${other}&de=${other2}`,
      ]);
    });

    test("receiving, step by step", async ({ page }) => {
      const t = await team(`quieto-r${width}`);
      const d = await draft(t);
      // Marks to photograph, and nothing left inside: every step open, each saying something.
      await written(
        t.reception,
        `UPDATE receptions SET damages = '[{"zone":"hood","kinds":["dent"]}]', step = 5 WHERE id = $1 RETURNING id`,
        [d.id],
      );
      await written(
        t.reception,
        "UPDATE receptions SET belongings = '[]', step = 6 WHERE id = $1 RETURNING id",
        [d.id],
      );
      await written(
        t.reception,
        "UPDATE receptions SET photos_none_reason = 'Sin cámara.', step = 7, brought_by_name = 'Iris Ñ Trae', brought_by_phone = NULL WHERE id = $1 RETURNING id",
        [d.id],
      );
      const blank = await draft(t, "motorcycle", 2);
      await signIn(page, t.reception.email);
      await still(page, [
        "/app/recibir",
        "/app/recibir?placa=ZZZ-901",
        ...[2, 3, 4, 5, 6, 7, 8].map((n) => stepUrl(d.id, n)),
        `${stepUrl(d.id, 2)}&cambiar=1`,
        stepUrl(blank.id, 3),
        "/app/recibir?placa=ZZZ-901&nuevo=1",
        "/app/recibir?placa=ZZZ-901&nuevo=1&q=Iris",
      ]);
    });

    test("a received reception, its corrections, its date and its voiding", async ({
      page,
    }) => {
      const t = await team(`quieto-v${width}`);
      const d = await draft(t);
      await receiveAsOwner(db, "id = $1", [d.id], { set: "damages = '[]'" });
      await signIn(page, t.owner.email);
      const at = `/app/recepciones/${d.id}`;
      await still(page, [
        at,
        `${at}/fecha`,
        `${at}/anular`,
        ...[2, 3, 4, 5, 6].map((n) => `${at}/corregir?paso=${n}`),
      ]);
      // A date already saved says its day under the field, before the scripts too (F2-L).
      await estimate(t, d.id);
      await still(page, [at, `${at}/fecha`]);
    });
  });
}

// On every row, WebKit could run it as the page arrived (docs/design-system.md, "Lists change without a jump").
test("a row of Equipo animates its size only as it leaves", async ({
  page,
}) => {
  const t = await team("quieto-fila");
  await signIn(page, t.owner.email);
  await page.goto("/app/ajustes/equipo");
  await page.getByLabel("Correo de la persona").fill(`fila.${stamp()}@x.test`);
  await choose(page, "Rol de la persona invitada", "Mecánico");
  await page.getByRole("button", { name: "Enviar invitación" }).click();
  const rows = page.locator("main li[data-live-key]");
  await expect(rows).toHaveCount(5);
  expect(
    await rows.evaluateAll((all) =>
      all.map((li) => getComputedStyle(li).transitionDuration),
    ),
  ).toEqual(Array(5).fill("0s"));

  await page.evaluate(() => {
    new MutationObserver(([m]) => {
      const row = m.target as HTMLElement;
      document.documentElement.dataset.ran = row
        .getAnimations()
        .map((a) => (a as CSSTransition).transitionProperty)
        .join(" ");
    }).observe(document.querySelector("main")!, {
      subtree: true,
      attributeFilter: ["data-leaving"],
    });
  });
  await page
    .getByRole("button", { name: `Quitar a ${t.mechanic.name} del taller` })
    .click();
  await page.getByRole("button", { name: "Sí, quitar" }).click();
  await expect(rows).toHaveCount(4);
  await expect(page.locator("html")).toHaveAttribute("data-ran", /padding-top/);
});
