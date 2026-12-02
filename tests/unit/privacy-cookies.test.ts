import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import Privacidad from "@/app/(marketing)/privacidad/page";
import { PILOT_SENT_COOKIE, PRIVACY } from "@/lib/pilot";
import { CODE_COOKIE } from "@/server/auth/code-step";
import { SHOP_COOKIE } from "@/server/auth/rules";

// Every cookie the app sets is named on /privacidad, with what it is for and how long it lasts.
const SRC = join(__dirname, "../../src");
const KNOWN: Record<string, string> = {
  SHOP_COOKIE,
  CODE_COOKIE,
  PILOT_SENT_COOKIE,
};
const walk = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? e.name === "generated"
        ? []
        : walk(join(dir, e.name))
      : /\.tsx?$/.test(e.name)
        ? [join(dir, e.name)]
        : [],
  );

// Supabase's cookies are set in the proxy under a variable; the page names them sb-…-auth-token.
function cookiesSet(text: string) {
  return [
    ...text.matchAll(
      /(?:cookies(?:\(\)\))?|jar)\.set\(\s*([A-Z][A-Z0-9_]*|"[^"]+"|'[^']+')/g,
    ),
  ].map((m) => m[1].replace(/^["']|["']$/g, ""));
}
const unknown = (names: string[]) =>
  names.filter((n) => !(n in KNOWN) && !/^[a-z]/.test(n));

describe("/privacidad", () => {
  const html = renderToStaticMarkup(Privacidad());

  it("the guardian finds a cookie the page does not know", () => {
    const sample =
      'jar.set(NEW_COOKIE, v);\n(await cookies()).set(\n  "otra", v);\nresponse.cookies.set(SHOP_COOKIE, v);';
    expect(cookiesSet(sample)).toEqual(["NEW_COOKIE", "otra", "SHOP_COOKIE"]);
    expect(unknown(cookiesSet(sample))).toEqual(["NEW_COOKIE"]);
  });

  it("every cookie the code sets is one the page names", () => {
    const set = walk(SRC).flatMap((f) =>
      cookiesSet(readFileSync(f, "utf8")).map((n) => [relative(SRC, f), n]),
    );
    expect(set.length).toBeGreaterThan(3);
    expect(set.filter(([, n]) => !(n in KNOWN) && !html.includes(n))).toEqual(
      [],
    );
  });

  it.each([...Object.values(KNOWN), "-auth-token"])("names %s", (name) => {
    expect(html).toContain(name);
  });

  it("is version 1.5", () => {
    expect(PRIVACY).toEqual({
      version: "1.5",
      date: "2 de diciembre de 2026",
    });
  });

  it("says the pilot's cookie holds no data and lasts an hour", () => {
    expect(html).toMatch(
      /mechaboard_piloto<\/code>: recuerda que usted envió la solicitud del piloto[^<]*No guarda ningún dato suyo y dura una hora\./,
    );
  });

  // F1-G: who else receives data, what, where and why; and how the 12 months run.
  it.each([
    ["Sentry", /Sentry<\/strong>, cuando algo falla/],
    ["PostHog", /PostHog<\/strong>, solo en el sitio publicado/],
    ["where both are", /con servidores en Estados Unidos/],
    ["no personal data", /Nunca su nombre, correo, teléfono/],
    [
      "the referring site, not its page",
      /el sitio desde el que llegó \(solo el sitio, no la página\)/,
    ],
    [
      "no cookies",
      /Sentry y PostHog no usan cookies ni guardan nada en su navegador/,
    ],
    ["Do Not Track", /Do Not Track/],
    [
      "the 12 months' start",
      /12 meses, contados desde la fecha y hora en que aceptó este aviso/,
    ],
    ["the job", /Una vez al día, Vercel Cron/],
    // F1-H2: the request lives in two places, and each copy has its own end.
    [
      "both copies",
      /Cuando usted envía la solicitud piloto, guardamos sus datos en nuestra base de datos y nos llega un aviso por correo con esos mismos datos/,
    ],
    [
      "the database copy's end",
      /En la base de datos se borran automáticamente a los 12 meses, contados desde la fecha y hora en que aceptó este aviso, salvo que su taller llegue a ser cliente/,
    ],
    [
      "the email copy's end",
      /La copia del correo la borramos cuando ya no la necesitamos para contactarle, o antes si usted nos lo pide a <a href="mailto:contacto@mechaboard\.com">contacto@mechaboard\.com<\/a>/,
    ],
  ])("names %s", (_, text) => {
    expect(html).toMatch(text);
  });
});
