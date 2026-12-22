import type { Page } from "@playwright/test";
import { choose, sent } from "../support/select";
import { toast } from "../support/toasts";
import {
  ageCode,
  codes,
  createAccount,
  fillShop,
  freshMinute,
  latestCode,
  named,
  registerShop,
  shopInvitationLink,
  signUp,
} from "../support/auth";
import { expect, test } from "../support/test";

// A refusal shows once the scripts run: Next puts its answer in the page's data, not its HTML.
const scripts = "**/_next/static/chunks/**/*.js";
const fieldInAddress = /[?&](name|phone|province|canton|roleForm)=/;

// Without scripts a click only starts the POST: a reload before its page lands would cancel it.
async function saved(page: Page, submit: () => Promise<void>) {
  const landed = page.waitForEvent(
    "framenavigated",
    (f) => f === page.mainFrame(),
  );
  await submit();
  await landed;
  await page.waitForLoadState("load");
}

function addresses(page: Page) {
  const seen: string[] = [];
  page.on("framenavigated", (f) => {
    if (f === page.mainFrame()) seen.push(f.url());
  });
  return seen;
}

test("opening a shop, the profile and the shop's details work before the scripts", async ({
  page,
}) => {
  const seen = addresses(page);
  const email = `formas+${Date.now()}@mechaboard.test`;
  await signUp(page, email, "Formas Ñandú");
  await page.goto(await shopInvitationLink(email, "Taller Ñ Sin Guion"));
  await page.route(scripts, (r) => r.abort());

  // Opening the shop.
  await page.reload();
  const shopPhone = page.getByLabel(/Teléfono del taller/);
  // Its hint under the field, not in its name.
  await expect(
    page.getByRole("textbox", { name: "Teléfono del taller", exact: true }),
  ).toHaveAccessibleDescription("8 dígitos, fijo o celular.");
  await fillShop(page, "Taller Ñ Sin Guion");
  // The app's own welcome mark (its scripts take it out of the address); not a field.
  await expect(page).toHaveURL(/\/app\?creado=[\w-]+$/);

  // The profile.
  await page.goto("/app/perfil");
  const phone = page.getByLabel(/^Teléfono/);
  await phone.fill("8888-1111");
  await saved(page, () =>
    page.getByRole("button", { name: "Guardar" }).click(),
  );
  await page.reload();
  await expect(phone).toHaveValue(/8888.?1111/);

  // The shop's details in Ajustes: another province's cantons come with «Ver cantones», the phone typed kept (F2-H).
  await page.goto("/app/ajustes");
  await shopPhone.fill("2551-1111");
  await page.getByLabel("Provincia").selectOption({ label: "Cartago" });
  await page.getByRole("button", { name: "Ver cantones" }).click();
  await expect(page).toHaveURL(/\/app\/ajustes\?recarga=[\w-]{22}$/);
  await expect(shopPhone).toHaveValue(/2551.?1111/);
  const cantons = page.getByLabel("Cantón").locator("option");
  await expect(cantons.filter({ hasText: "Paraíso" })).toHaveCount(1);
  await expect(cantons.filter({ hasText: "Escazú" })).toHaveCount(0);
  await page.getByLabel("Cantón").selectOption({ label: "Paraíso" });
  await saved(page, () =>
    page.getByRole("button", { name: "Guardar cambios" }).click(),
  );
  await page.reload();
  await expect(shopPhone).toHaveValue(/2551.?1111/);
  await expect(page.getByLabel("Cantón")).toHaveValue("302");
  // Enter in a field saves, as «Guardar cambios» does: «Ver cantones» comes after the form's default button.
  await shopPhone.fill("2551-2222");
  await saved(page, () => shopPhone.press("Enter"));
  await expect(page).toHaveURL(/\/app\/ajustes\?aviso=taller-guardado$/);
  await page.reload();
  await expect(shopPhone).toHaveValue(/2551.?2222/);

  expect(seen.filter((u) => fieldInAddress.test(u))).toEqual([]);
});

test("signing in with a code works before the scripts: the email, the code page, the code", async ({
  page,
  context,
}) => {
  const seen = addresses(page);
  const email = `sincodigo+${Date.now()}@mechaboard.test`;
  await createAccount(email);
  await named(email, "Sin Código Ñandú");
  const held = async () =>
    (await context.cookies()).find((c) => c.name === "mechaboard_code");
  await page.route(scripts, (r) => r.abort());

  // Without the cookie the code page is the email step.
  await page.goto("/entrar/codigo");
  await expect(page).toHaveURL(/\/entrar$/);

  await page.getByLabel("Correo").fill(email);
  await page.getByRole("button", { name: "Enviarme un código" }).click();
  await expect(page).toHaveURL(/\/entrar\/codigo$/);
  await expect(page.getByText(email)).toBeVisible();
  // The address travels in an httpOnly cookie that lives as long as the code.
  const cookie = await held();
  expect(cookie?.httpOnly).toBe(true);
  expect(cookie!.expires * 1000 - Date.now()).toBeLessThanOrEqual(600_000);
  expect(cookie!.expires * 1000 - Date.now()).toBeGreaterThan(500_000);
  // A reload keeps the step.
  await page.reload();
  await expect(page).toHaveURL(/\/entrar\/codigo$/);
  await expect(page.getByText(email)).toBeVisible();

  // "Usar otro correo" goes back and forgets the address.
  await page.getByRole("button", { name: "Usar otro correo" }).click();
  await expect(page).toHaveURL(/\/entrar$/);
  expect(await held()).toBeUndefined();

  // Again, sending the code too; locally Auth takes one request per address a second.
  await page.waitForTimeout(1100);
  const before = (await codes(email)).length;
  await page.getByLabel("Correo").fill(email);
  await freshMinute(email);
  await page.getByRole("button", { name: "Enviarme un código" }).click();
  await expect(page).toHaveURL(/\/entrar\/codigo$/);
  await page.getByLabel("Código").fill(await latestCode(email, before));
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page).toHaveURL(/\/sin-taller$/);
  expect(await held()).toBeUndefined();
  // The address never in any address the browser went to.
  expect(
    seen.filter(
      (u) => u.includes(email) || u.includes(encodeURIComponent(email)),
    ),
  ).toEqual([]);
});

test("'Otro código' works before the scripts once a minute has passed since the code", async ({
  page,
  context,
}) => {
  test.setTimeout(90_000);
  const email = `otrocodigo+${Date.now()}@mechaboard.test`;
  await createAccount(email);
  await named(email, "Otro Código Ñandú");
  await page.route(scripts, (r) => r.abort());
  await page.goto("/entrar");
  await page.getByLabel("Correo").fill(email);
  await page.getByRole("button", { name: "Enviarme un código" }).click();
  await expect(page).toHaveURL(/\/entrar\/codigo$/);
  const resend = page.getByRole("button", { name: /Otro código/ });
  await expect(resend).toBeDisabled();
  // The cookie says the code went out over a minute ago: a reload is enough, no real wait.
  await ageCode(context);
  await page.reload();
  await expect(resend).toBeEnabled();
  // Locally Auth allows one code per address a second; sooner, it answers too_many_codes.
  await page.waitForTimeout(1100);
  const before = (await codes(email)).length;
  await resend.click();
  // A plain page that says so: a reload is a GET, and sends no other code.
  await expect(page).toHaveURL(/\/entrar\/codigo\?reenviado=1$/);
  // The answer after the 303, rendered by the server as the same toast.
  await expect(
    toast(
      page,
      "status",
      "Si su correo está registrado, le mandamos otro código.",
    ),
  ).toBeVisible();
  await expect
    .poll(async () => (await codes(email)).length, { timeout: 15_000 })
    .toBe(before + 1);
  await page.waitForTimeout(1100);
  await page.reload();
  await page.waitForTimeout(2000);
  expect((await codes(email)).length).toBe(before + 1);
});

test("before the scripts, a signed-out person on a deep page signs in and lands back on it", async ({
  page,
  context,
}) => {
  const email = `vuelta+${Date.now()}@mechaboard.test`;
  await registerShop(page, email, "Vuelta Ñandú", "Taller Ñ Vuelta");
  await context.clearCookies();
  await page.route(scripts, (r) => r.abort());

  // Signed out, the deep page sends to sign-in with itself as next.
  await page.goto("/app/ajustes/equipo");
  await expect(page).toHaveURL(/\/entrar\?next=%2Fapp%2Fajustes%2Fequipo$/);
  const before = (await codes(email)).length;
  await page.getByLabel("Correo").fill(email);
  await freshMinute(email);
  await page.getByRole("button", { name: "Enviarme un código" }).click();
  await expect(page).toHaveURL(
    /\/entrar\/codigo\?next=%2Fapp%2Fajustes%2Fequipo$/,
  );
  // A reload of the code page keeps next.
  await page.reload();
  await page.getByLabel("Código").fill(await latestCode(email, before));
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page).toHaveURL(/\/app\/ajustes\/equipo$/);

  // Signed in, the sign-in pages send on, to next or to /app.
  await page.goto("/entrar?next=%2Fapp%2Fperfil");
  await expect(page).toHaveURL(/\/app\/perfil$/);
  await page.goto("/entrar?next=%2F%2Fevil.com");
  await expect(page).toHaveURL(/\/app$/);
});

test("a refusal keeps what was typed, with the reason beside its field", async ({
  page,
}) => {
  await page.goto("/entrar");
  await page.getByLabel("Correo").fill("no-es-un-correo");
  await page.getByRole("button", { name: "Enviarme un código" }).click();
  await expect(page.getByLabel("Correo")).toHaveAccessibleDescription(
    "Escriba un correo válido, por ejemplo nombre@gmail.com.",
  );
  await expect(page.getByLabel("Correo")).toHaveValue("no-es-un-correo");

  await registerShop(
    page,
    `rechazos+${Date.now()}@mechaboard.test`,
    "Rechazos Ñandú",
    "Taller Ñ Rechazos",
  );
  await expect(page).toHaveURL(/\/app$/);

  await page.goto("/app/perfil");
  const phone = page.getByLabel(/^Teléfono/);
  await phone.fill("123");
  await page.getByRole("button", { name: "Guardar" }).click();
  await expect(phone).toHaveAccessibleDescription(
    "Escriba los 8 dígitos de su teléfono, o déjelo vacío.",
  );
  await expect(phone).toHaveValue("123");
  await expect(page.getByLabel("Nombre y apellido")).toHaveValue(
    "Rechazos Ñandú",
  );

  await page.goto("/app/ajustes");
  const shopPhone = page.getByLabel(/Teléfono del taller/);
  await page.getByLabel("Nombre del taller").fill("Taller Ñ Rechazado");
  await choose(page, "Provincia", "San José");
  await choose(page, "Cantón", "Desamparados");
  await shopPhone.fill("123");
  await page.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(shopPhone).toHaveAccessibleDescription(
    /Escriba los 8 dígitos del teléfono del taller\./,
  );
  await expect(shopPhone).toHaveValue("123");
  await expect(page.getByLabel("Nombre del taller")).toHaveValue(
    "Taller Ñ Rechazado",
  );
  await expect(sent(page, "canton")).toHaveValue("103");
  // Corrected, it saves the place chosen before the refusal.
  await shopPhone.fill("2551-2222");
  await page.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(page.getByText("Datos del taller guardados.")).toBeVisible();
  await expect(sent(page, "canton")).toHaveValue("103");
  await page.reload();
  await expect(sent(page, "canton")).toHaveValue("103");
  // Another province and back, the same canton again: a refusal still keeps it.
  await choose(page, "Provincia", "Cartago");
  await choose(page, "Provincia", "San José");
  await choose(page, "Cantón", "Desamparados");
  await shopPhone.fill("123");
  await page.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(shopPhone).toHaveAccessibleDescription(
    /Escriba los 8 dígitos del teléfono del taller\./,
  );
  await expect(sent(page, "canton")).toHaveValue("103");

  // An invitation the server refuses at delivery keeps the address typed.
  await page.goto("/app/ajustes/equipo");
  await page.getByRole("radio", { name: "Por correo" }).click();
  const address = page.getByLabel("Correo de la persona");
  const failing = `no-llega+${Date.now()}@example.com`;
  await address.fill(failing);
  await choose(page, "Rol de la persona invitada", "Mecánico");
  await page.getByRole("button", { name: "Enviar invitación" }).click();
  await expect(page.getByText(/el correo no salió/)).toBeVisible();
  await expect(address).toHaveValue(failing);
});

test("a place chosen before the scripts arrive survives them", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const email = `lugar+${Date.now()}@mechaboard.test`;
  await signUp(page, email, "Lugar Ñandú");
  await page.goto(await shopInvitationLink(email, "Taller Ñ Lugar"));
  await expect(page.getByLabel("Nombre del taller")).toBeVisible();
  let release = () => {};
  const held = new Promise<void>((r) => (release = r));
  await page.route(scripts, async (r) => {
    await held;
    await r.continue();
  });
  await page.reload({ waitUntil: "commit" });
  const name = page.getByLabel("Nombre del taller");
  await name.fill("Taller Ñ Lugar Nuevo");
  await page.getByLabel("Provincia").selectOption({ label: "Cartago" });
  // Its cantons come with the page again, the name typed kept (F2-H); that page's scripts wait too.
  await page.getByRole("button", { name: "Ver cantones" }).click();
  await expect(page).toHaveURL(/[?&]recarga=[\w-]{22}/);
  await expect(name).toHaveValue("Taller Ñ Lugar Nuevo");
  await page.getByLabel("Cantón").selectOption({ label: "Paraíso" });
  release();
  // The skin shows what the native select held, and the form still sends it.
  await expect(
    page.getByRole("combobox", { name: "Provincia", exact: true }),
  ).toHaveText("Cartago");
  await expect(
    page.getByRole("combobox", { name: "Cantón", exact: true }),
  ).toHaveValue("Paraíso");
  await expect(sent(page, "province")).toHaveValue("3");
  await expect(sent(page, "canton")).toHaveValue("302");
});
