import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import Privacidad from "@/app/(marketing)/privacidad/page";
import { PILOT_SENT_COOKIE, PRIVACY } from "@/lib/pilot";
import { CODE_COOKIE } from "@/server/auth/code-step";
import { ENROL_COOKIE } from "@/server/auth/enrolment";
import { ADMIN_COOKIE, DRAFT_COOKIE, SHOP_COOKIE } from "@/server/auth/rules";

// Every cookie the app sets is named on /privacidad, with what it is for and how long it lasts.
const SRC = join(__dirname, "../../src");
const KNOWN: Record<string, string> = {
  SHOP_COOKIE,
  CODE_COOKIE,
  PILOT_SENT_COOKIE,
  DRAFT_COOKIE,
  ADMIN_COOKIE,
  ENROL_COOKIE,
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

  it("is version 1.7", () => {
    expect(PRIVACY).toEqual({
      version: "1.7",
      date: "4 de diciembre de 2026",
    });
  });

  // F1-L: neutral sign-in, Google's empty accounts, the IP hash's hour, and Registro's addresses.
  it("says what the sign-in check reads, and that only a withheld code is noted, with no address", () => {
    expect(html).toContain(
      "Antes de mandar un código, revisamos si su correo tiene una cuenta con nombre o una invitación pendiente. Esa revisión no guarda su correo ni lo que responde; el registro técnico del servidor solo anota que no se mandó un código, sin el correo.",
    );
  });

  it("says a Google sign-in with no account here leaves none behind", () => {
    expect(html).toContain(
      "Si entra con Google y su correo no tiene una cuenta ni una invitación pendiente, borramos de una vez la cuenta que se creó",
    );
  });

  it("says the pilot form's IP hash goes after an hour", () => {
    expect(html).toContain(
      "la huella se borra en la limpieza diaria, una vez pasada la hora que cuenta el límite",
    );
    expect(html).not.toContain("la huella se guarda con su solicitud");
  });

  it("says Registro shows the address only while the invitation exists", () => {
    expect(html).toContain(
      "Mientras la invitación existe, Administración ve en ese registro el correo completo, tomado de la invitación; cuando la invitación se borra, solo queda el enmascarado.",
    );
  });

  // F1-K amendment 6: the admin's log as it is, never "not even you" (the project's owner can, from Supabase).
  it("promises nothing about the log that Supabase's owner could break", () => {
    expect(html).not.toMatch(/ni siquiera|nadie la puede|nadie lo puede/i);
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
    // F1-K: app accounts (answer 9), shop invitations, empty accounts, Administración, the sign-in limit.
    [
      "what each person and shop keeps",
      /De cada persona guardamos su correo, su nombre/,
    ],
    [
      "who sees others' contacts",
      /El correo y el teléfono de las demás solo los ven los roles Dueño y Administración/,
    ],
    [
      "leaving a shop",
      /Su cuenta sigue, para sus otros talleres o para volver: para volver, pida que le inviten de nuevo\./,
    ],
    [
      "empty accounts' end",
      /se borra sola 30 días después de su última entrada, salvo que para entonces tenga una invitación pendiente/,
    ],
    ["asking for deletion", /si quiere que la borremos, escriba a/],
    [
      "shop invitations' end",
      /Las que no se usan se borran 90 días después de vencer o de anularse; la que se usa se guarda mientras exista el taller que abrió/,
    ],
    [
      "what Administración sees and does not",
      /No ve nada de adentro de un taller: ni carros, ni clientes, ni órdenes, ni su equipo/,
    ],
    [
      "what the log names",
      /Cada invitación y lo que pasó con ella queda en un registro: quién la escribió, la mandó o la anuló, el nombre de quien la usó y el taller que abrió, con el correo enmascarado/,
    ],
    [
      "the log, as amendment 6 words it",
      /Ese registro lo escribe solo la base de datos, y ninguna pantalla ni ningún rol de la aplicación lo puede cambiar ni borrar/,
    ],
    [
      "the sign-in limit's hashes",
      /una huella cifrada de la dirección IP y otra del correo de cada pedido, nunca la dirección ni el correo\. Cada una sirve una hora y se borra en la limpieza diaria siguiente/,
    ],
    [
      "the pilot form's IP hash and its end",
      /la huella se borra en la limpieza diaria, una vez pasada la hora que cuenta el límite/,
    ],
    [
      "everything the daily job deletes, and that each step reaches only its own",
      /Ese mismo proceso borra también las invitaciones para abrir un taller que no se usaron, las huellas de los pedidos de códigos y de IP de las solicitudes, y las cuentas que quedaron solo con su correo, en los plazos que se dicen arriba\. En cada paso solo puede ver y borrar lo que ese paso borra, nada más/,
    ],
  ])("names %s", (_, text) => {
    expect(html).toMatch(text);
  });
});
