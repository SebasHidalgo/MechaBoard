import { createHmac } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { PILOT_SENT_COOKIE } from "../../src/lib/pilot";
import { chooseEither } from "../support/select";
import {
  countToasts,
  neverAgain,
  onceFromAddress,
  toast,
} from "../support/toasts";
import { testIp } from "../support/unique";

// PILOT_FAKE=1 (playwright.config.ts) writes saves, emails and drops to PILOT_FAKE_LOG instead.

// The answer is a toast; what follows stays on the page, where the form was.
const NEXT_STEP = "Le escribimos por WhatsApp en un máximo de 2 días hábiles.";
// R15: only words; the invitation itself comes from Administración.
const INVITE_STEP =
  "Si su taller entra al piloto, le mandamos por correo la invitación para abrirlo.";
const sentToast = (page: Page) =>
  toast(page, "status", /^Recibimos su solicitud\.$/);
const panel = (page: Page) => page.locator("#demo").getByText(NEXT_STEP);
async function expectSent(page: Page) {
  await expect(sentToast(page)).toBeVisible();
  await expect(panel(page)).toBeVisible();
  await expect(page.locator("#demo").getByText(INVITE_STEP)).toBeVisible();
}

// Each test gets its own client IP, so the rate limit and the log count it alone.
const ownIp = () => testIp(test.info().parallelIndex);

type Event = { event: string; ipHash: string; detail: string };
function events(ip: string): Event[] {
  const file = process.env.PILOT_FAKE_LOG!;
  if (!existsSync(file)) return [];
  const hash = createHmac("sha256", "e2e-salt").update(ip).digest("hex");
  return readFileSync(file, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l) as Event)
    .filter((e) => e.ipHash === hash);
}
const names = (ip: string) => () => events(ip).map((e) => e.event);

async function openForm(page: Page, ip: string) {
  await page.setExtraHTTPHeaders({ "x-forwarded-for": ip });
  // A fresh load each time: going to the same #demo URL would only move the hash.
  await page.goto("about:blank");
  await page.goto("/#demo", { waitUntil: "networkidle" });
  return page.locator("#demo form");
}

async function fill(form: Locator, consent = true) {
  await form.getByLabel("Su nombre").fill("  Ñandú Muñoz ");
  await form.getByLabel("Nombre del taller").fill("Taller Ñ Sample");
  await form.getByLabel(/WhatsApp/).fill("8123-4567");
  await chooseEither(form, "Mecánicos en el taller", "mecanicos", "1 a 2");
  if (consent) await form.getByRole("checkbox", { name: /Acepto/ }).check();
}

const send = (form: Locator) =>
  form.getByRole("button", { name: "Quiero ser taller piloto" }).click();

// Waits for the server's answer: a busy dev server can take longer than an assertion's 5 s.
async function sendToServer(form: Locator, submit = () => send(form)) {
  const answered = form
    .page()
    .waitForResponse(
      (r) =>
        r.request().method() === "POST" &&
        !!r.request().headers()["next-action"],
    );
  await submit();
  await answered;
}

test("consent error, then the box, then send again: saved and emailed", async ({
  page,
}) => {
  const ip = ownIp();
  const form = await openForm(page, ip);
  await fill(form, false);
  await send(form);
  const consent = form.getByRole("checkbox", { name: /Acepto/ });
  await expect(form.locator("#err-consentimiento")).toContainText(
    "consentimiento",
  );
  await expect(consent).toBeFocused();
  await expect(
    form.getByRole("link", { name: "aviso de privacidad" }),
  ).toHaveAttribute("href", "/privacidad");
  await consent.check();
  await expect(form.locator("#err-consentimiento")).toHaveCount(0);
  await sendToServer(form);
  await expectSent(page);
  await expect(page.locator("#demo .done")).toBeFocused();
  await expect.poll(names(ip)).toEqual(["saved", "emailed"]);
});

// Seven full loads and a send, as long as the sixth-request tests: their budget too (F2-E2's flake).
test("the answer's toast shows once: never again by link, Back, Forward or a reload", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await countToasts(page);
  const form = await openForm(page, ownIp());
  await fill(form);
  await sendToServer(form);
  await neverAgain(page, /^Recibimos su solicitud\.$/, {
    away: () =>
      page
        .locator("footer")
        .getByRole("link", { name: "Aviso de privacidad" })
        .click(),
    back: () => page.getByRole("link", { name: "Volver al inicio" }).click(),
    here: /\/(#demo)?$/,
  });
});

// No part that streams in ever shows with JavaScript off: a send's answer is drawn with its page (F2-J2, docs/forms.md).
test.describe("with JavaScript off", () => {
  test.use({ javaScriptEnabled: false });
  test("a send's answers show: each field's problem at its field with its toast, the thank-you, a refusal's toast", async ({
    page,
  }) => {
    const form = await openForm(page, ownIp());
    await fill(form, false);
    await form.getByLabel(/WhatsApp/).fill("2222-3333");
    const posted = page.waitForResponse((r) => r.request().method() === "POST");
    await send(form);
    expect((await posted).status()).toBe(303);
    await expect(page).toHaveURL(
      /\/\?campos=whatsapp\.fijo,consentimiento\.vacio#demo$/,
    );
    await expect(form.locator("#err-whatsapp")).toContainText(
      "Ese número es fijo",
    );
    await expect(form.locator("#err-consentimiento")).toHaveText(
      "Para enviarla necesitamos su consentimiento.",
    );
    await expect(
      toast(page, "alert", /^Sus datos no se guardaron/, "warning"),
    ).toBeVisible();
    // WebKit goes back to #demo as the load ends: a click before it lands elsewhere.
    await page.waitForLoadState("load");
    // Typed again, as the toast asks: sent, its thank-you in the form's place.
    await fill(form);
    await send(form);
    await expect(page).toHaveURL(/\/\?enviado=1#demo$/);
    await expectSent(page);
    await expect(page.locator("#demo form")).toBeHidden();
    await page.goto("/?piloto=limitado#demo");
    await expect(
      toast(page, "alert", "Intente de nuevo dentro de una hora", "warning"),
    ).toBeVisible();
    await expect(page.locator("#demo form")).toBeVisible();
  });
});

test("a refusal before the scripts shows once: the address forgets it", async ({
  page,
}) => {
  await countToasts(page);
  await onceFromAddress(
    page,
    "/?piloto=fallo#demo",
    /No pudimos enviar su solicitud/,
    {
      param: "piloto",
      kind: "alert",
    },
  );
});

test("a sent answer before the scripts shows once: the address forgets it", async ({
  page,
  context,
  baseURL,
}) => {
  await countToasts(page);
  await context.addCookies([
    { name: PILOT_SENT_COOKIE, value: "1", url: baseURL! },
  ]);
  await onceFromAddress(
    page,
    "/?enviado=1#demo",
    /^Recibimos su solicitud\.$/,
    {
      param: "enviado",
    },
  );
});

test("an autofill-speed send is saved", async ({ page }) => {
  const ip = ownIp();
  const form = await openForm(page, ip);
  // Filled and sent in one browser task, as autofill does.
  await sendToServer(form, () =>
    form.evaluate((f: HTMLFormElement) => {
      // By name: a select's id is on its skin once the scripts run.
      const set = (n: string, v: string) => {
        const el = f.querySelector<HTMLInputElement>(`[name="${n}"]`)!;
        el.value = v;
        el.dispatchEvent(new Event("input", { bubbles: true }));
        el.dispatchEvent(new Event("change", { bubbles: true }));
      };
      set("nombre", "Ñandú Muñoz");
      set("taller", "Taller Ñ Sample");
      set("whatsapp", "81234567");
      set("mecanicos", "11+");
      (f.elements.namedItem("consentimiento") as HTMLInputElement).checked =
        true;
      f.requestSubmit();
    }),
  );
  await expectSent(page);
  await expect.poll(names(ip)).toEqual(["saved", "emailed"]);
  expect(events(ip)[0].detail).toBe("11+");
});

test("a filled honeypot is dropped and logged, never saved", async ({
  page,
}) => {
  const ip = ownIp();
  const form = await openForm(page, ip);
  await fill(form);
  await form
    .locator('input[name="campo_extra"]')
    .evaluate((el: HTMLInputElement) => (el.value = "http://spam.example"));
  await sendToServer(form);
  // Same answer as a person, so the bot learns nothing.
  await expectSent(page);
  await expect
    .poll(() => events(ip))
    .toEqual([
      expect.objectContaining({ event: "pilot.dropped", detail: "honeypot" }),
    ]);
});

test("a sixth request in an hour from one IP is refused and logged", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const ip = ownIp();
  for (let i = 0; i < 6; i++) {
    const form = await openForm(page, ip);
    await fill(form);
    await sendToServer(form);
    if (i < 5) await expectSent(page);
  }
  const form = page.locator("#demo form");
  // Not the form's fault: a warning toast, the form still there.
  await expect(
    toast(page, "alert", "Intente de nuevo dentro de una hora", "warning"),
  ).toBeVisible();
  await expect(form.getByRole("alert")).toHaveCount(0);
  // What was typed stays.
  await expect(form.getByLabel("Nombre del taller")).toHaveValue(
    "Taller Ñ Sample",
  );
  await expect
    .poll(() => events(ip).filter((e) => e.event === "pilot.dropped"))
    .toEqual([expect.objectContaining({ detail: "rate_limit" })]);
});

const scripts = "**/_next/static/chunks/**/*.js";

test("before the scripts, a sent request lands on a plain page: a reload sends nothing again", async ({
  page,
}) => {
  const ip = ownIp();
  await page.route(scripts, (r) => r.abort());
  const form = await openForm(page, ip);
  await fill(form);
  const posted = page.waitForResponse((r) => r.request().method() === "POST");
  await send(form);
  expect((await posted).status()).toBe(303);
  await expect(page).toHaveURL(/\/\?enviado=1#demo$/);
  await expectSent(page);
  const reloaded = page.waitForRequest((r) => r.isNavigationRequest());
  await page.reload();
  expect((await reloaded).method()).toBe("GET");
  await expectSent(page);
  await expect.poll(names(ip)).toEqual(["saved", "emailed"]);
  // The plain page is the form again, for another send.
  await page.goto("/#demo");
  await expect(page.locator("#demo form")).toBeVisible();
  await expect(panel(page)).toHaveCount(0);
});

// The sent page's address carries no data and no sent state: whoever opens a shared one gets the form.
test("before the scripts, the sent page's link opened by someone else shows the form", async ({
  page,
  browser,
}) => {
  await page.route(scripts, (r) => r.abort());
  const form = await openForm(page, ownIp());
  await fill(form);
  await send(form);
  await expect(page).toHaveURL(/\/\?enviado=1#demo$/);
  await expectSent(page);
  const other = await (await browser.newContext()).newPage();
  await other.route(scripts, (r) => r.abort());
  await other.goto(page.url());
  await expect(other.locator("#demo form")).toBeVisible();
  await expect(panel(other)).toHaveCount(0);
  await expect(sentToast(other)).toHaveCount(0);
  await other.context().close();
});

// The landing is prerendered: before the scripts, a field's problem travels as a code and shows at the field.
test("before the scripts, each field's problem is at its field after a 303, never its value in the address", async ({
  page,
}) => {
  await page.route(scripts, (r) => r.abort());
  const form = await openForm(page, ownIp());
  await fill(form, false);
  await form.getByLabel(/WhatsApp/).fill("2222-3333");
  const posted = page.waitForResponse((r) => r.request().method() === "POST");
  await send(form);
  expect((await posted).status()).toBe(303);
  await expect(page).toHaveURL(
    /\/\?campos=whatsapp\.fijo,consentimiento\.vacio#demo$/,
  );
  expect(page.url()).not.toMatch(/2222|3333|%C3%91and%C3%BA|Taller/);
  const again = page.locator("#demo form");
  await expect(again.locator("#err-whatsapp")).toContainText(
    "Ese número es fijo",
  );
  await expect(again.locator("#err-consentimiento")).toHaveText(
    "Para enviarla necesitamos su consentimiento.",
  );
  await expect(again.locator("#err-nombre")).toHaveCount(0);
  // Its border says it too, in the message's red; a field without a problem keeps its own.
  const danger = await again
    .locator("#err-whatsapp")
    .evaluate((e) => getComputedStyle(e).color);
  const border = (label: RegExp) =>
    again.getByLabel(label).evaluate((e) => getComputedStyle(e).borderTopColor);
  expect(await border(/WhatsApp/)).toBe(danger);
  expect(await border(/Su nombre/)).not.toBe(danger);
  await expect(sentToast(page)).toHaveCount(0);
  // What was typed is never in the address, so it is gone: the toast says to type it again.
  await expect(again.getByLabel("Su nombre")).toHaveValue("");
  await expect(
    toast(
      page,
      "alert",
      "Sus datos no se guardaron: vuelva a escribirlos, corrija lo marcado y envíe de nuevo.",
      "warning",
    ),
  ).toBeVisible();
  // Each problem describes its field, the consent box too (its message sits outside its label).
  await expect(
    again.getByRole("checkbox", { name: /Acepto/ }),
  ).toHaveAccessibleDescription("Para enviarla necesitamos su consentimiento.");

  // The scripts arrive: the form takes the problems over, once each, and clears one when fixed.
  await page.unroute(scripts);
  await page.reload({ waitUntil: "networkidle" });
  const phone = again.getByRole("textbox", { name: /WhatsApp/ });
  await expect(phone).toHaveAttribute("aria-invalid", "true");
  await expect(again.locator("#err-whatsapp")).toHaveCount(1);
  // The address drops the codes: a reload or a copied link never shows them again.
  await expect(page).toHaveURL(/\/#demo$/);
  await phone.fill("8123-4567");
  await expect(again.locator("#err-whatsapp")).toHaveCount(0);
  await expect(again.locator("#err-consentimiento")).toHaveCount(1);
});

// The landing is prerendered: before the scripts, a refusal travels as a code, as a success does.
test("before the scripts, the sixth request is refused with the same toast, after a 303", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const ip = ownIp();
  await page.route(scripts, (r) => r.abort());
  for (let i = 0; i < 6; i++) {
    const form = await openForm(page, ip);
    await fill(form);
    const posted = page.waitForResponse((r) => r.request().method() === "POST");
    await send(form);
    expect((await posted).status()).toBe(303);
  }
  await expect(page).toHaveURL(/\/\?piloto=limitado#demo$/);
  await expect(
    toast(page, "alert", "Intente de nuevo dentro de una hora", "warning"),
  ).toBeVisible();
  await expect(page.locator("#demo form")).toBeVisible();
});

test("a send that never reaches the server is an error toast, and what was typed stays", async ({
  page,
}) => {
  const form = await openForm(page, ownIp());
  await fill(form);
  await page.route("**/*", (r) =>
    r.request().method() === "POST" && r.request().headers()["next-action"]
      ? r.abort("internetdisconnected")
      : r.continue(),
  );
  await send(form);
  await expect(toast(page, "alert", "No hay conexión")).toBeVisible();
  await expect(form.getByLabel("Nombre del taller")).toHaveValue(
    "Taller Ñ Sample",
  );
  await expect(sentToast(page)).toHaveCount(0);
});

test("the form's fields are in the page's first HTML, once: only its token streams in after", async ({
  request,
}) => {
  const html = await (await request.get("/")).text();
  expect(html.match(/name="nombre"/g)).toHaveLength(1);
  expect(html.match(/name="formToken"/g)).toHaveLength(1);
  // React streams a Suspense boundary's content in a hidden segment that replaces its fallback.
  const streamed = html.search(/<div hidden id="S:/);
  if (streamed >= 0)
    expect(html.indexOf('name="nombre"')).toBeLessThan(streamed);
});

test("a double tap sends one request: the second answers as the first did", async ({
  page,
}) => {
  const ip = ownIp();
  const form = await openForm(page, ip);
  await fill(form);
  let answers = 0;
  page.on("response", (r) => {
    if (r.request().method() === "POST" && r.request().headers()["next-action"])
      answers++;
  });
  // Both taps land before React draws the button disabled: the screen cannot stop the second.
  await form.evaluate((f: HTMLFormElement) => {
    f.requestSubmit();
    f.requestSubmit();
  });
  await expect.poll(() => answers, { timeout: 15_000 }).toBe(2);
  await expectSent(page);
  await expect.poll(names(ip)).toEqual(["saved", "emailed", "form.replayed"]);
});

// docs/forms.md: shaped as typed, a pasted +506 fits, typing past 8 digits does nothing, an error goes on the next change.
test("the WhatsApp field: 8123-4567 as typed, +506 pasted, no 9th digit, its error gone on change", async ({
  page,
}) => {
  const form = await openForm(page, ownIp());
  const phone = form.getByRole("textbox", { name: /WhatsApp/ });
  await expect(phone).toHaveAttribute("inputmode", "tel");
  await phone.pressSequentially("812345678");
  await expect(phone).toHaveValue("8123-4567");
  // fill() inserts it all at once, as a paste does.
  await phone.fill("+506 8123 4567");
  await expect(phone).toHaveValue("8123-4567");
  await phone.fill("2222-3333");
  await send(form);
  await expect(form.locator("#err-whatsapp")).toContainText(
    "Ese número es fijo",
  );
  // One more change, still a landline: the problem goes until the next send says it again.
  await phone.press("End");
  await phone.press("Backspace");
  await expect(phone).toHaveValue("2222-333");
  await expect(form.locator("#err-whatsapp")).toHaveCount(0);
  await expect(phone).not.toHaveAttribute("aria-invalid", "true");
});

test("rejects a name made of spaces, then clears the error", async ({
  page,
}) => {
  const form = await openForm(page, ownIp());
  await fill(form);
  await form.getByLabel("Su nombre").fill("   ");
  await send(form);
  await expect(sentToast(page)).toHaveCount(0);
  const name = form.getByRole("textbox", { name: /Su nombre/ });
  await expect(name).toHaveAttribute("aria-invalid", "true");
  await expect(name).toBeFocused();
  await expect(form.locator("#err-nombre")).toHaveText("Escriba su nombre.");
  await name.fill("Ñandú");
  await expect(form.locator("#err-nombre")).toHaveCount(0);
});

test("a field's problem never moves its neighbour in the row", async ({
  page,
}) => {
  test.skip(
    (page.viewportSize()?.width ?? 0) < 640,
    "one column below 640 px: no neighbour",
  );
  const form = await openForm(page, ownIp());
  await fill(form);
  await form.getByLabel("Su nombre").fill("");
  const top = (label: string) =>
    form
      .getByLabel(label)
      .evaluate((el) => Math.round(el.getBoundingClientRect().top + scrollY));
  const before = await top("Nombre del taller");
  expect(await top("Su nombre")).toBe(before);
  await send(form);
  await expect(form.locator("#err-nombre")).toBeVisible();
  expect(await top("Nombre del taller")).toBe(before);
});

test("rejects a landline for WhatsApp", async ({ page }) => {
  const form = await openForm(page, ownIp());
  await fill(form);
  await form.getByLabel(/WhatsApp/).fill("2222-2222");
  await send(form);
  await expect(form.locator("#err-whatsapp")).toContainText(
    "Ese número es fijo",
  );
});
