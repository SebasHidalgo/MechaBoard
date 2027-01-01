import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import Privacidad from "@/app/(marketing)/privacidad/page";
import { PILOT_SENT_COOKIE, PRIVACY } from "@/lib/pilot";
import { CODE_COOKIE } from "@/server/auth/code-step";
import { ENROL_COOKIE } from "@/server/auth/enrolment";
import { ANSWER_COOKIE } from "@/server/actions/carry";
import { ADMIN_COOKIE, DRAFT_COOKIE, SHOP_COOKIE } from "@/server/auth/rules";
import {
  REMEMBER_DAYS,
  SESSION_COOKIE,
  SESSION_MINUTES,
} from "@/server/modules/receptions/link-access";

// Every cookie the app sets is named on /privacidad, with what it is for and how long it lasts.
const SRC = join(__dirname, "../../src");
const KNOWN: Record<string, string> = {
  SHOP_COOKIE,
  CODE_COOKIE,
  PILOT_SENT_COOKIE,
  DRAFT_COOKIE,
  ADMIN_COOKIE,
  ENROL_COOKIE,
  ANSWER_COOKIE,
  SESSION_COOKIE,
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
    /(?:cookies(?:\(\)\))?|jar)\.set\(\s*([A-Z][A-Z0-9_]*|"[^"]+"|'[^']+')/g,
    // Set with its options in one object (the link's session, F2-K).
    /\bname:\s*([A-Z][A-Z0-9_]*_COOKIE)\b/g,
  ].flatMap((re) =>
    [...text.matchAll(re)].map((m) => m[1].replace(/^["']|["']$/g, "")),
  );
}
const unknown = (names: string[]) =>
  names.filter((n) => !(n in KNOWN) && !/^[a-z]/.test(n));

describe("/privacidad", () => {
  const html = renderToStaticMarkup(Privacidad());

  it("the guardian finds a cookie the page does not know", () => {
    const sample =
      'jar.set(NEW_COOKIE, v);\n(await cookies()).set(\n  "otra", v);\nresponse.cookies.set(SHOP_COOKIE, v);\nconst options = { name: OTHER_COOKIE, path };';
    expect(cookiesSet(sample)).toEqual([
      "NEW_COOKIE",
      "otra",
      "SHOP_COOKIE",
      "OTHER_COOKIE",
    ]);
    expect(unknown(cookiesSet(sample))).toEqual(["NEW_COOKIE", "OTHER_COOKIE"]);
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

  // docs/f3.md, R21: the one place a name outlives its membership.
  it("says whose name stays in a work order after leaving the shop, and after the account", () => {
    expect(html).toContain(
      "salvo en las órdenes de trabajo en las que hizo algo: ahí queda escrito, para que el taller sepa quién lo hizo, también si su cuenta se borra.",
    );
  });

  it("is version 1.16", () => {
    expect(PRIVACY).toEqual({
      version: "1.16",
      date: "1 de enero de 2027",
    });
  });

  // F2-H: «Ver marcas» and the like keep what was typed on the server, briefly, for the person who typed it; F2-I: a refusal before the scripts too.
  it("says what a reload or a refusal before the scripts keeps on the server, for whom and how long", () => {
    expect(html).toContain(
      "Si toca «Ver marcas», «Ver modelos» o «Ver cantones» antes de que la página termine de cargar, o si un formulario de la app no se pudo guardar en ese momento, la página vuelve con lo que usted escribió en ese formulario (nunca un código de verificación): lo guardamos cifrado en el servidor, con los datos que el formulario mostraba, por 10 minutos, solo para usted y en ese taller.",
    );
  });

  // E3: the loader remembers nothing; any use of the browser's storage needs this page first (F2-D2: a form's draft).
  it("only a form's draft uses the browser's storage, and the page says so", () => {
    // This page names it; any other file that does uses it.
    const users = walk(SRC).filter(
      (f) =>
        !f.includes("privacidad") &&
        /\b(sessionStorage|localStorage|indexedDB)\b/.test(
          readFileSync(f, "utf8"),
        ),
    );
    expect(users.map((f) => relative(SRC, f).replace(/\\/g, "/"))).toEqual([
      "components/kept-form.tsx",
    ]);
    expect(readFileSync(users[0], "utf8")).not.toMatch(
      /\b(localStorage|indexedDB)\b/,
    );
    expect(html).toContain(
      "Mientras usted escribe en un formulario de este sitio, su navegador guarda lo escrito, y los datos que el formulario mostraba, solo en esa pestaña (sessionStorage), para no perderlo si recarga la página y avisarle si otra persona cambió algo mientras tanto. Se borra al salir del formulario, al guardarlo, al cerrar sesión o al cerrar la pestaña, y nunca sale de su navegador.",
    );
    expect(html).not.toContain("mb-persiana");
    expect(html).not.toContain("animación de carga");
  });

  // F1-M: named accounts without a shop, Auth's own log, the team link's ten minutes, and the daily job's hour.
  it("says a named account with no shop and no invitation goes after 90 days, never an admin's", () => {
    expect(html).toContain(
      "Una cuenta con nombre que no pertenece a ningún taller y no tiene una invitación pendiente se borra sola 90 días después de salir de su último taller, o de crearse si nunca tuvo uno.",
    );
    expect(html).not.toContain("Una cuenta con nombre no se borra sola");
  });

  it("says what Supabase keeps of each sign-in, for how long, and what goes with the account", () => {
    expect(html).toContain(
      "Supabase, que guarda las cuentas, anota cada entrada, cada código pedido y cada salida en un registro técnico con su correo, la dirección IP desde la que lo hizo y la hora. Ese registro se borra a los 90 días; al borrar una cuenta, borramos de una vez sus anotaciones.",
    );
    expect(html).toContain(
      "Supabase guarda además sus propios registros de servicio, con la dirección IP de cada llamada, hasta siete días.",
    );
  });

  it("says a team link's sign-up leaves a ten-minute trace, as a hash", () => {
    expect(html).toContain(
      "Al entrar desde un enlace de invitación a un equipo, guardamos por 10 minutos una huella (hash) de su correo, o solo la del enlace si entra con Google, para que la cuenta se pueda crear; se borra sola.",
    );
  });

  // F1-L: neutral sign-in, Google's empty accounts, the IP hash's hour, and Registro's addresses.
  it("says what the sign-in check reads, and that only a withheld code is noted, with no address", () => {
    expect(html).toContain(
      "Antes de mandar un código, revisamos si su correo tiene una cuenta con nombre o una invitación pendiente. Esa revisión no guarda su correo ni lo que responde; el registro técnico del servidor solo anota que no se mandó un código, sin el correo.",
    );
  });

  it("says a Google sign-in with no invitation makes no account, and none is left behind", () => {
    expect(html).toContain(
      "Si entra con Google sin una invitación para ese correo, Supabase no crea la cuenta y le avisamos que no encontramos una invitación; si aun así quedara una cuenta sin nombre ni invitación pendiente, la borramos de una vez.",
    );
  });

  it("says the pilot form's IP hash goes with the next daily run after its hour", () => {
    expect(html).toContain(
      "la huella se borra en la limpieza diaria siguiente a la hora que cuenta el límite (así que puede durar hasta un día)",
    );
    expect(html).not.toContain("la huella se guarda con su solicitud");
  });

  it("says Registro shows the address only while the invitation exists", () => {
    expect(html).toContain(
      "Mientras la invitación existe, Administración ve en ese registro el correo completo, tomado de la invitación; cuando la invitación se borra, solo queda el enmascarado.",
    );
  });

  // F2-K: the shops' customers, each claim with its rule in docs/f2.md; the times are the code's own.
  const section = html.slice(
    html.indexOf('id="clientes-de-los-talleres"'),
    html.indexOf("Para qué los usamos"),
  );
  const customers = [...section.matchAll(/>([^<]+)/g)]
    .map(([, text]) => text)
    .join("")
    .replace(/\s+/g, " ");
  it.each([
    ["who answers for them (R13)", "El responsable de esos datos es el taller"],
    ["on the shop's behalf (R13)", "los guarda por encargo del taller"],
    [
      "the photos, without where they were taken (R9)",
      "vuelve a dibujar cada foto, así que no lleva la ubicación",
    ],
    [
      "what an acceptance keeps (R14, R16)",
      "también el correo al que llegó el código, como respaldo de quién aceptó",
    ],
    [
      "who sees the contacts (R12)",
      "El teléfono, el correo y las notas no los ve el rol Mecánico",
    ],
    [
      "who sees the identification (R12)",
      "La identificación completa la ven los roles Dueño y Administración del taller; Recepción, solo el final",
    ],
    [
      "where (R13)",
      "se guardan en Supabase y pasan por Vercel, y los correos con códigos los envía Resend: los tres, en Estados Unidos",
    ],
    [
      "how long a customer's data stays, and what comes after 5 years (R15, F2-K2)",
      "Mientras el taller no borre a un cliente, sus datos, sus recepciones y sus fotos se conservan, hasta 5 años después de su última recepción (o de agregarlo, si no tuvo ninguna). Entonces el Dueño del taller ve un aviso en la aplicación: puede borrarlo o conservarlo, y en un año le volvemos a preguntar. Si en 30 días no responde, la limpieza diaria borra al cliente como si lo hubiera borrado el Dueño.",
    ],
    [
      "the notice's version with each acceptance (R14, F2-K2)",
      "y qué versión del aviso de privacidad para el cliente estaba vigente",
    ],
    [
      "what a download leaves out, and the line it leaves (F2-K2)",
      "La descarga no incluye quién trajo el vehículo, que es otra persona, y cada una queda anotada en el historial del taller: quién la hizo, de cuál cliente y cuándo.",
    ],
    ["a draft's end (R15)", "después de 7 días sin cambios"],
    ["what an erasure takes at once (R16)", "se borran de una vez"],
    [
      "the evidence, for whom and until when (R16)",
      "solo para los roles Dueño y Administración del taller, hasta que cada recepción cumple 12 meses",
    ],
    [
      "the link's days (R10)",
      "Dura 30 días, y el taller lo puede anular antes",
    ],
    [
      "the code by email (R10)",
      "hace falta un código que llega a ese correo y dura 10 minutos",
    ],
    [
      "the session, «Recordar…» and its cookie, for that alone (R10)",
      `por ${SESSION_MINUTES} minutos, o por ${REMEMBER_DAYS} días si la persona marca «Recordar este dispositivo»; «Salir» lo termina antes. Para eso, y solo para eso, guarda la cookie ${SESSION_COOKIE}`,
    ],
    [
      "the hashes and their end (R10)",
      "De cada código guardamos solo una huella (hash), y otra del correo al que llegó; se borran en la limpieza diaria, después de terminado ese día",
    ],
    [
      "the session's own hash of the address (R10)",
      "también una huella del correo; se borran en la limpieza diaria, después de que ese acceso termina, también si terminó con «Salir»",
    ],
    ["the lock (R10)", "con 10 seguidos, el enlace se bloquea"],
    [
      "who brought it, their phone too (R8, R12)",
      "quién lo trajo, con su teléfono si el taller lo anota",
    ],
    [
      "the hash of an identification Recepción checks (R12)",
      "guardamos una huella (hash) de ella, para limitar cuántas puede revisar. Cuenta solo ese día, y se borra en la limpieza diaria siguiente; si el taller borra al cliente, la de su identificación se borra de una vez",
    ],
    [
      "what the export holds, and no more (R16)",
      "puede descargar los datos del cliente, de sus vehículos, de sus recepciones, con las fotos, y de sus órdenes, y puede borrarlo",
    ],
    [
      "what a work order keeps (F3-A)",
      "quién se llevó el vehículo y, si volvió un paso o se fue sin terminar, el motivo",
    ],
    [
      "an order's texts set apart for 12 months after an erasure (docs/f3.md, R27)",
      "quién se llevó el vehículo y los motivos de la orden quedan aparte, como respaldo, solo para los roles Dueño y Administración del taller, hasta que cada recepción cumple 12 meses",
    ],
    [
      "no erasure with a vehicle in the shop (docs/f3.md, R8)",
      "Mientras un vehículo suyo esté en el taller, el cliente no se puede borrar",
    ],
    [
      "a missed try's IP hash (R10)",
      "guardamos una huella cifrada de su dirección IP, nunca la dirección: sirve una hora",
    ],
    [
      "the rights, before the shop, with our help (R13)",
      "le ayudamos en 5 días hábiles como máximo",
    ],
  ])("the shops' customers: says %s", (_, text) => {
    expect(customers).toContain(text);
  });

  // The export leaves out who did each thing, the links and the trail (docs/f2.md, F2-K).
  it("never says the shop can download all it holds of a customer", () => {
    expect(customers).not.toContain("todo lo que guarda");
  });

  // R15 (F2-K2): the database decides who is due, when they go and how long «Conservar» lasts.
  it("the years and the days it promises are the database's", () => {
    const sql = readFileSync("prisma/sql/bootstrap.sql", "utf8");
    const part = (name: string) =>
      sql.split(`CREATE OR REPLACE FUNCTION app.${name}(`)[1].split("$$;")[0];
    expect(part("customer_due")).toContain("interval '5 years'");
    expect(part("erase_due_customer")).toContain("interval '30 days'");
    expect(part("customer_retention_guard")).toContain("interval '1 year'");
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
    ["asking for deletion", /Si quiere que la borremos antes, escriba a/],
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
      /la huella se borra en la limpieza diaria siguiente a la hora que cuenta el límite/,
    ],
    [
      "everything the daily job deletes, and that each step reaches only its own",
      /Ese mismo proceso borra también las invitaciones para abrir un taller que no se usaron, las huellas de los pedidos de códigos y de IP de las solicitudes, las cuentas que quedaron solo con su correo, las cuentas con nombre sin taller ni invitación, y el registro técnico de Supabase, en los plazos que se dicen arriba\. En cada paso solo puede ver y borrar lo que ese paso borra, nada más/,
    ],
  ])("names %s", (_, text) => {
    expect(html).toMatch(text);
  });
});
