import type { Browser, Page } from "@playwright/test";
import { registerShop } from "../support/auth";
import { toast } from "../support/toasts";
import { expect, test } from "../support/test";

// JavaScript turned off, not held back: no inline script runs either, so a part streamed after the page's first one never shows (docs/forms.md).

async function plain(browser: Browser, page: Page) {
  const context = await browser.newContext({
    ...test.info().project.use,
    javaScriptEnabled: false,
    storageState: await page.context().storageState(),
  });
  return context.newPage();
}

// Shown at the top of the page, under the bar: never off screen or hidden in the document.
async function atTop(p: Page, card: ReturnType<typeof toast>) {
  await expect(card).toBeVisible();
  const box = (await card.boundingBox())!;
  expect(box.y).toBeLessThan(p.viewportSize()!.height / 2);
}

test.describe
  .serial("without scripts, every answer shows at the top of the page", () => {
  let page: Page;
  test.beforeAll(async ({ browser }) => {
    page = await browser.newPage(test.info().project.use);
    await registerShop(
      page,
      `sin-scripts+${Date.now()}@mechaboard.test`,
      "Begoña Núñez",
      "Taller Sin Scripts",
    );
  });
  test.afterAll(() => page?.context().close());

  test("a success after a redirect", async ({ browser }) => {
    const p = await plain(browser, page);
    await p.goto("/app/perfil?aviso=perfil-guardado");
    await atTop(p, toast(p, "status", "Cambios guardados.", "success"));
  });

  test("the sign-in's code step says nothing of a sixth digit that sends itself (F2-K2)", async ({
    browser,
  }) => {
    const context = await browser.newContext({
      ...test.info().project.use,
      javaScriptEnabled: false,
    });
    const p = await context.newPage();
    await p.goto("/entrar");
    await p.getByLabel("Correo").fill(`sexto+${Date.now()}@mechaboard.test`);
    await p.getByRole("button", { name: "Enviarme un código" }).click();
    await expect(p).toHaveURL(/\/entrar\/codigo/);
    await expect(p.getByText("Puede pegarlo completo.")).toBeVisible();
    await expect(p.getByText(/sexto dígito/)).toBeHidden();
    await context.close();
  });

  test("an error after a redirect", async ({ browser }) => {
    const p = await plain(browser, page);
    await p.goto("/app?aviso=sesion-abierta");
    await atTop(
      p,
      toast(
        p,
        "alert",
        "No se pudo cerrar la sesión. Intente de nuevo.",
        "error",
      ),
    );
  });

  test("a warning after a redirect", async ({ browser }) => {
    const p = await plain(browser, page);
    await p.goto("/app/clientes?aviso=cliente-no-esta");
    await atTop(
      p,
      toast(p, "alert", "Ese cliente ya no está en el taller.", "warning"),
    );
  });
});
