import {
  expect,
  test,
  type Page,
  type PlaywrightWorkerArgs,
  type PlaywrightWorkerOptions,
  type TestInfo,
} from "@playwright/test";
import { signUp } from "../support/auth";
import { toast } from "../support/toasts";

// Shop computers are shared: signing out is a full page load, so the next person finds nothing.
async function fresh(page: Page, leftovers: string[]) {
  await expect(page).toHaveURL(/\/entrar/);
  // A new document: what the old one set is gone.
  expect(
    await page.evaluate(() => (window as { __before?: true }).__before),
  ).toBeUndefined();
  const html = await page.content();
  for (const word of leftovers) expect(html).not.toContain(word);
}

const mark = (page: Page) =>
  page.evaluate(() => {
    (window as { __before?: true }).__before = true;
  });

test("signing out from the shop leaves nothing of the person's pages in the document", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const email = `compartida+${Date.now()}@mechaboard.test`;
  await signUp(page, email, "Persona Compartida");
  await page.getByLabel("Nombre del taller").fill("Taller Ñ Compartido");
  await page.getByLabel("Provincia").selectOption({ label: "Cartago" });
  await page.getByLabel("Cantón").selectOption({ label: "Paraíso" });
  await page.getByLabel(/Teléfono del taller/).fill("2551-0000");
  await page.getByRole("button", { name: "Crear taller" }).click();
  await expect(page).toHaveURL(/\/app/);
  // A few of the shop's pages, as a day's work leaves them in the browser.
  await page.goto("/app/ajustes/equipo");
  await page.getByRole("link", { name: "Ajustes" }).first().click();
  await expect(page).toHaveURL(/\/app\/ajustes$/);
  await page.getByRole("link", { name: "Inicio" }).first().click();
  await expect(page).toHaveURL(/\/app$/);
  await mark(page);
  await page.getByRole("button", { name: /Su cuenta/ }).click();
  await page.getByRole("button", { name: "Cerrar sesión" }).click();
  await fresh(page, ["Taller Ñ Compartido", "Persona Compartida", email]);
});

test("a sign-out posted with another site's origin is refused: the person stays, and an error toast says to try again", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const email = `rechazada+${Date.now()}@mechaboard.test`;
  await signUp(page, email, "Salida Rechazada");
  await page.getByLabel("Nombre del taller").fill("Taller Ñ Rechazo");
  await page.getByLabel("Provincia").selectOption({ label: "Cartago" });
  await page.getByLabel("Cantón").selectOption({ label: "Paraíso" });
  await page.getByLabel(/Teléfono del taller/).fill("2551-0000");
  await page.getByRole("button", { name: "Crear taller" }).click();
  await expect(page).toHaveURL(/\/app/);
  // What the screen cannot block: another site's page posts the sign-out form.
  const app = new URL(page.url()).origin;
  await page.route("http://otro.example/**", (r) =>
    r.fulfill({
      contentType: "text/html",
      body: `<form method="post" action="${app}/auth/salir"><button>Salir</button></form>`,
    }),
  );
  await page.goto("http://otro.example/");
  await page.getByRole("button", { name: "Salir" }).click();
  await expect(
    toast(
      page,
      "alert",
      "No se pudo cerrar la sesión. Intente de nuevo.",
      "error",
    ),
  ).toBeVisible();
  await expect(page).toHaveURL(/\/app$/);
  await expect(page.getByText("Taller Ñ Rechazo").first()).toBeVisible();
});

test("signing out from a first-run page is a full page load too", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const email = `primera-salida+${Date.now()}@mechaboard.test`;
  await signUp(page, email, "Primera Salida");
  await expect(page).toHaveURL(/\/crear-taller/);
  await mark(page);
  await page
    .getByRole("button", { name: "¿No es usted? Cerrar sesión" })
    .click();
  await fresh(page, ["Primera Salida", email]);
});

// What a page showed the moment the browser brought it up: restored from its cache, or loaded.
type Shown = { persisted: boolean; rendered: boolean; person: boolean };

// A browser as a person's: Playwright turns Chromium's back-forward cache off, and its headless shell has none.
async function personBrowser(
  {
    playwright,
    browserName,
  }: Pick<PlaywrightWorkerArgs, "playwright"> &
    Pick<PlaywrightWorkerOptions, "browserName">,
  testInfo: TestInfo,
  words: string[],
) {
  const { launchOptions, ...device } = testInfo.project.use;
  const browser = await playwright[browserName].launch({
    ...launchOptions,
    ...(browserName === "chromium" && { channel: "chromium" }),
    ignoreDefaultArgs: ["--disable-back-forward-cache"],
  });
  const context = await browser.newContext({
    baseURL: device.baseURL,
    viewport: device.viewport,
    userAgent: device.userAgent,
    isMobile: device.isMobile,
    hasTouch: device.hasTouch,
    deviceScaleFactor: device.deviceScaleFactor,
  });
  // Runs before the page's own scripts in every document, so it sees a restored page first.
  await context.addInitScript((words: string[]) => {
    addEventListener("pageshow", (e) => {
      const root = document.documentElement;
      const shown: Shown = {
        persisted: e.persisted,
        rendered:
          root.checkVisibility({ visibilityProperty: true }) &&
          !!document.body?.checkVisibility({ visibilityProperty: true }),
        person: words.some((w) => document.body?.innerText.includes(w)),
      };
      const all = JSON.parse(sessionStorage.getItem("shown") ?? "[]");
      sessionStorage.setItem("shown", JSON.stringify([...all, shown]));
    });
  }, words);
  const page = await context.newPage();
  const shown = async () =>
    (await page.evaluate(() =>
      JSON.parse(sessionStorage.getItem("shown") ?? "[]"),
    )) as Shown[];
  const forget = () =>
    page.evaluate(() => sessionStorage.setItem("shown", "[]"));
  return { browser, page, shown, forget };
}

async function owner(page: Page, tag: string) {
  const email = `${tag}+${Date.now()}@mechaboard.test`;
  const name = `Persona ${tag} Ñ`;
  const shop = `Taller Ñ ${tag} ${Date.now()}`;
  await signUp(page, email, name);
  await page.getByLabel("Nombre del taller").fill(shop);
  await page.getByLabel("Provincia").selectOption({ label: "Cartago" });
  await page.getByLabel("Cantón").selectOption({ label: "Paraíso" });
  await page.getByLabel(/Teléfono del taller/).fill("2551-0000");
  await page.getByRole("button", { name: "Crear taller" }).click();
  await expect(page).toHaveURL(/\/app/);
  return { email, name, shop };
}

const signOut = async (page: Page) => {
  await page.getByRole("button", { name: /Su cuenta/ }).click();
  await page.getByRole("button", { name: "Cerrar sesión" }).click();
};

// A page restored from the cache fires no load event.
const back = { waitUntil: "commit" } as const;

test("after signing out, Back and Forward never show the person's pages, from the browser's cache or the router's", async ({
  playwright,
  browserName,
}, testInfo) => {
  test.setTimeout(150_000);
  const tag = `atras${Date.now()}`;
  const words = [`Persona ${tag} Ñ`, `Taller Ñ ${tag}`];
  const { browser, page, shown, forget } = await personBrowser(
    { playwright, browserName },
    testInfo,
    words,
  );
  const who = await owner(page, tag);
  // Full loads and the router's soft ones: both kinds of history entry behind the sign-out.
  await page.goto("/app/ajustes");
  await page.goto("/app/perfil");
  await page.getByRole("link", { name: "Ajustes" }).first().click();
  await expect(page).toHaveURL(/\/app\/ajustes$/);
  await page.getByRole("link", { name: "Inicio" }).first().click();
  await expect(page).toHaveURL(/\/app$/);
  await signOut(page);
  await expect(page).toHaveURL(/\/entrar/);
  await forget();

  for (const step of ["back", "back", "back", "forward", "forward", "back"]) {
    await (step === "back" ? page.goBack(back) : page.goForward(back));
    await expect(page).toHaveURL(/\/entrar/, { timeout: 15_000 });
    await page.waitForLoadState();
    const html = await page.content();
    for (const word of [who.name, who.shop, who.email])
      expect(html).not.toContain(word);
  }
  expect((await shown()).filter((s) => s.rendered && s.person)).toEqual([]);
  await browser.close();
});

test("a person's page the browser brings back from its cache shows nothing until the server answers again", async ({
  playwright,
  browserName,
}, testInfo) => {
  test.skip(
    browserName === "webkit",
    "Playwright's WebKit keeps no back-forward cache; Safari does, and runs the same code",
  );
  test.setTimeout(150_000);
  const tag = `cache${Date.now()}`;
  const { browser, page, shown, forget } = await personBrowser(
    { playwright, browserName },
    testInfo,
    [`Persona ${tag} Ñ`, `Taller Ñ ${tag}`],
  );
  const who = await owner(page, tag);
  await page.goto("/app/perfil");
  // A full load away and back: the cache brings the whole document back, as it left.
  await page.goto("/privacidad");
  await forget();
  await page.goBack(back);
  await expect(page).toHaveURL(/\/app\/perfil$/);
  await expect(page.getByLabel("Nombre y apellido")).toHaveValue(who.name);
  const [restored, ...after] = await shown();
  expect(restored).toMatchObject({ persisted: true, rendered: false });
  // Then a new document, the server's answer, shows the page again.
  expect(after.at(-1)).toMatchObject({ persisted: false, rendered: true });
  await browser.close();
});

test("signing out blanks the page as the form leaves, before the browser keeps any picture of it", async ({
  page,
}) => {
  test.setTimeout(150_000);
  await owner(page, `salida${Date.now()}`);
  // Heard after the page's own listeners: what the page was as the sign-out left it.
  await page.evaluate(() =>
    addEventListener("submit", () =>
      sessionStorage.setItem(
        "posted",
        String(
          document.documentElement.checkVisibility({
            visibilityProperty: true,
          }),
        ),
      ),
    ),
  );
  await signOut(page);
  await expect(page).toHaveURL(/\/entrar/);
  await expect(page.getByLabel("Correo")).toBeVisible();
  expect(await page.evaluate(() => sessionStorage.getItem("posted"))).toBe(
    "false",
  );
});

test("a sign-out the person stops shows the page again", async ({ page }) => {
  test.setTimeout(150_000);
  await owner(page, `parada${Date.now()}`);
  await page.clock.install();
  // As the browser's Stop: the post ends with no new document, and this one stays.
  await page.route("**/auth/salir", (route) => route.abort("aborted"));
  await signOut(page);
  const rendered = () =>
    page.evaluate(() =>
      document.documentElement.checkVisibility({ visibilityProperty: true }),
    );
  expect(await rendered()).toBe(false);
  await page.clock.runFor(10_000);
  expect(await rendered()).toBe(true);
  await expect(page).toHaveURL(/\/app/);
});
