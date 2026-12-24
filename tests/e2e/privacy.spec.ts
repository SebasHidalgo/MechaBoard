import { expect, test } from "@playwright/test";

test("/privacidad names the controller, the purpose, the transfer and the rights", async ({
  page,
}) => {
  await page.goto("/privacidad");
  await expect(
    page.getByRole("heading", { level: 1, name: "Aviso de privacidad" }),
  ).toBeVisible();
  for (const text of [
    /Guillermo Hidalgo es el responsable/,
    /Los del formulario, solo para contactarle sobre el programa de talleres piloto/,
    /consentimiento/,
    /transferencia internacional/,
    /12 meses/,
    /La copia del correo la borramos cuando ya no la necesitamos para contactarle/,
    /acceso/,
    /Versión 1\.15 · 23 de diciembre de 2026/,
    // F2-K: the shops' customers and their link.
    /El responsable de esos datos es el taller/,
    /Para eso, y solo para eso, guarda la cookie mb_enlace/,
    /hasta que cada recepción cumple 12 meses/,
    // F2-D2: a form's carried answer, and what is typed kept in the tab.
    /mechaboard_respuesta: si un formulario de la app no se pudo guardar/,
    /su navegador guarda lo escrito, y los datos que el formulario mostraba, solo en esa pestaña \(sessionStorage\)/,
    /Esa revisión no guarda su correo ni lo que responde; el registro técnico del servidor solo anota que no se mandó un código, sin el correo/,
    /el nombre de la persona \(si todavía no tiene cuenta\)/,
    /Sentry y PostHog no usan cookies ni guardan nada en su navegador/,
    // Mail to the contact address: kept and answered in Resend, no other service named for it.
    /Si nos escribe a contacto@mechaboard\.com, ese correo llega, se guarda y se responde en Resend/,
    // F2-H: a reload's values, kept on the server for that person in that shop; F2-I: a refused form's too.
    /Si toca «Ver marcas», «Ver modelos» o «Ver cantones» antes de que la página termine de cargar, o si un formulario de la app no se pudo guardar en ese momento, la página vuelve con lo que usted escribió en ese formulario \(nunca un código de verificación\): lo guardamos cifrado en el servidor, con los datos que el formulario mostraba, por 10 minutos, solo para usted y en ese taller\./,
  ])
    await expect(page.locator("main")).toContainText(text);
});

test("the footer links the contact, WhatsApp and the notice", async ({
  page,
}) => {
  await page.goto("/");
  const footer = page.locator("footer");
  await expect(footer.getByRole("link", { name: /@/ })).toHaveAttribute(
    "href",
    /^mailto:/,
  );
  await expect(footer.getByRole("link", { name: /WhatsApp/ })).toHaveAttribute(
    "href",
    /^https:\/\/wa\.me\/506\d{8}$/,
  );
  await footer.getByRole("link", { name: "Aviso de privacidad" }).click();
  await expect(page).toHaveURL(/\/privacidad$/);
});

test("prices are labelled as launch estimates", async ({ page }) => {
  await page.goto("/");
  const pricing = page.locator("#precios");
  await expect(pricing).toContainText(
    "Precios estimados de lanzamiento, se confirman con los talleres piloto",
  );
  await expect(pricing).not.toContainText("Todo incluido al lanzar");
  const more = pricing.getByRole("link", {
    name: "¿Más de 10 mecánicos? Hablemos",
  });
  await expect(more).toHaveAttribute("href", "#demo");
  expect((await more.boundingBox())!.height).toBeGreaterThanOrEqual(44);
});
