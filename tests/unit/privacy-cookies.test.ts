import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import Privacidad from "@/app/(marketing)/privacidad/page";
import { PRIVACY } from "@/lib/pilot";
import { CODE_COOKIE } from "@/server/auth/code-step";
import { SHOP_COOKIE } from "@/server/auth/rules";

// Every cookie the app sets is named on /privacidad, with what it is for and how long it lasts.
const SRC = join(__dirname, "../../src");
const KNOWN: Record<string, string> = { SHOP_COOKIE, CODE_COOKIE };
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

  it("is version 1.3", () => {
    expect(PRIVACY).toEqual({
      version: "1.3",
      date: "30 de noviembre de 2026",
    });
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
    ["the job", /una vez al día, Vercel Cron/],
  ])("names %s", (_, text) => {
    expect(html).toMatch(text);
  });
});
