import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { brand } from "@/lib/brand";

// E3: the landing's tab says «MechaBoard»; every other page its section first, then the name.
const APP = join(__dirname, "../../src/app");
const files = readdirSync(APP, { recursive: true })
  .map(String)
  .filter((f) => /\.tsx?$/.test(f))
  .map((f) => f.replaceAll("\\", "/"));

// The object literal after `metadata: Metadata =` or returned by generateMetadata, to its closing brace.
function metadataOf(text: string) {
  const at = text.search(/metadata: Metadata = \{|generateMetadata/);
  if (at < 0) return null;
  const open = text.indexOf("{", at);
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === "{") depth++;
    if (text[i] === "}" && --depth === 0) return text.slice(open, i + 1);
  }
  return null;
}

// Each page's own title, before the root's " · MechaBoard"; the landing has none, so it is the name alone.
const TITLES: Record<string, string> = {
  "(marketing)/privacidad/page.tsx": "Privacidad",
  "(app)/entrar/page.tsx": "Entrar",
  "(app)/entrar/codigo/page.tsx": "Código de entrada",
  "(app)/entrar/nombre/page.tsx": "Su nombre",
  "(app)/registro/page.tsx": "Abrir su taller",
  "(app)/registro/[token]/page.tsx": "Abrir su taller",
  "(app)/invitacion/[token]/page.tsx": "Invitación",
  "(app)/sin-taller/page.tsx": "Sin taller",
  "(app)/elegir-taller/page.tsx": "Elegir taller",
  "(app)/app/page.tsx": "Pizarra",
  "(app)/app/ajustes/page.tsx": "Ajustes",
  "(app)/app/ajustes/aviso/page.tsx": "Aviso de privacidad",
  "(app)/app/ajustes/equipo/page.tsx": "Equipo",
  "(app)/app/ajustes/equipo/historial/page.tsx": "Historial",
  "(app)/app/perfil/page.tsx": "Mi perfil",
  "(app)/app/clientes/page.tsx": "Clientes",
  "(app)/app/clientes/nuevo/page.tsx": "Nuevo cliente",
  "(app)/app/clientes/[id]/page.tsx": "Cliente",
  "(app)/app/clientes/[id]/borrar/page.tsx": "Borrar cliente",
  "(app)/app/clientes/[id]/editar/page.tsx": "Editar cliente",
  "(app)/app/clientes/[id]/vehiculos/nuevo/page.tsx": "Nuevo vehículo",
  "(app)/app/vehiculos/[id]/page.tsx": "Vehículo",
  "(app)/app/vehiculos/[id]/editar/page.tsx": "Editar vehículo",
  "(app)/app/vehiculos/[id]/dueno/page.tsx": "Cambiar dueño",
  "(app)/app/ordenes/entregadas/page.tsx": "Entregadas",
  "(app)/app/ordenes/[id]/page.tsx": "Orden",
  "(app)/app/ordenes/[id]/asignar/page.tsx": "Asignar la orden",
  "(app)/app/ordenes/[id]/devolver/page.tsx": "Devolver un paso",
  "(app)/app/ordenes/[id]/entregar/page.tsx": "Entregar el vehículo",
  "(app)/app/recepciones/[id]/page.tsx": "Recepción",
  "(app)/app/recepciones/[id]/corregir/page.tsx": "Corregir recepción",
  "(app)/app/recepciones/[id]/anular/page.tsx": "Anular recepción",
  "(app)/app/recepciones/[id]/fecha/page.tsx": "Fecha estimada",
  "(app)/app/recibir/page.tsx": "Recibir",
  "(app)/admin/(panel)/page.tsx": "Solicitudes",
  "(app)/admin/(panel)/invitaciones/page.tsx": "Invitaciones",
  "(app)/admin/(panel)/invitar/page.tsx": "Invitar",
  "(app)/admin/(panel)/talleres/page.tsx": "Talleres",
  "(app)/admin/(panel)/registro/page.tsx": "Registro",
  "(app)/admin/(panel)/registro/catalogo/page.tsx": "Registro del catálogo",
  "(app)/admin/(panel)/catalogo/page.tsx": "Catálogo",
  "(app)/admin/(panel)/catalogo/[entry]/page.tsx": "Decidir",
  "(app)/admin/(panel)/catalogo/nombres/page.tsx": "Nombres del catálogo",
  "(app)/admin/(panel)/catalogo/decididos/page.tsx": "Decididos",
  "(app)/admin/seguridad/page.tsx": "Seguridad",
  "(app)/admin/verificar/page.tsx": "Código de seguridad",
  "design/page.tsx": "Sistema de diseño",
  "design/dibujos/page.tsx": "Dibujos",
  "r/[token]/page.tsx": "Comprobante",
  "r/[token]/aviso/page.tsx": "Aviso de privacidad",
  "not-found.tsx": "Página no encontrada",
};
// Pages that only throw, to show the error page and its own title.
const THROWS = ["dev/error/page.tsx", "dev/error-global/page.tsx"];
// The landing's two pages, `/` and its twin drawn with a send's answer (F2-J2), share its metadata.
const LANDINGS = ["(marketing)/page.tsx", "(marketing)/respuesta/page.tsx"];
const LANDING_METADATA = "(marketing)/Landing.tsx";
// The not-found answers share one title (src/components/page-answers.tsx).
const NOT_FOUND_TITLE = readFileSync(
  join(__dirname, "../../src/components/page-answers.tsx"),
  "utf8",
).match(/NOT_FOUND_TITLE = "([^"]+)"/)?.[1];
const titleOf = (f: string) => {
  const meta = metadataOf(readFileSync(join(APP, f), "utf8"));
  if (meta && /^\s{2}title: NOT_FOUND_TITLE,$/m.test(meta))
    return NOT_FOUND_TITLE;
  return meta?.match(/^\s{2}title: "([^"]+)",$/m)?.[1];
};

describe("the tab's title", () => {
  it("finds a page's own title in a sample", () => {
    const sample =
      'export const metadata: Metadata = {\n  title: "Ajustes",\n  openGraph: { title: "x" },\n};';
    expect(metadataOf(sample)).toMatch(/^\s{2}title: "Ajustes",$/m);
  });

  it("is the product's name by default, and a section's name before it", () => {
    const root = metadataOf(readFileSync(join(APP, "layout.tsx"), "utf8"));
    expect(root).toMatch(/^\s{4}default: brand\.name,$/m);
    expect(root).toMatch(/^\s{4}template: `%s · \$\{brand\.name\}`,$/m);
    expect(brand.name).toBe("MechaBoard");
  });

  it("is the name alone on the landing", () => {
    expect(
      metadataOf(readFileSync(join(APP, LANDING_METADATA), "utf8")),
    ).not.toMatch(/^\s{2}title:/m);
    for (const page of LANDINGS)
      expect(readFileSync(join(APP, page), "utf8"), page).toMatch(
        /^export \{ metadata \} from "\.\.?\/Landing";$/m,
      );
  });

  it("is each page's section, short", () => {
    for (const [file, title] of Object.entries(TITLES)) {
      expect(titleOf(file), file).toBe(title);
      expect(title.length, file).toBeLessThanOrEqual(22);
    }
  });

  it("is set for every page there is, and never by a layout below the root", () => {
    const pages = files.filter((f) => /(^|\/)(page|not-found)\.tsx$/.test(f));
    expect(
      pages.filter((f) => !LANDINGS.includes(f) && !THROWS.includes(f)).sort(),
    ).toEqual(Object.keys(TITLES).sort());
    const layouts = files
      .filter((f) => /(^|\/)layout\.tsx$/.test(f) && f !== "layout.tsx")
      .filter((f) =>
        /^\s{2}title:/m.test(
          metadataOf(readFileSync(join(APP, f), "utf8")) ?? "",
        ),
      );
    expect(layouts).toEqual([]);
  });

  it("is Administración's section only for someone on its list", () => {
    const pages = files.filter((f) => /^\(app\)\/admin\/.*page\.tsx$/.test(f));
    expect(pages.length).toBe(12);
    for (const f of pages)
      expect(readFileSync(join(APP, f), "utf8"), f).toContain(
        "export const generateMetadata = adminTitle({",
      );
  });

  it("says «Error» on the error pages, which cannot export metadata", () => {
    for (const f of ["error.tsx", "global-error.tsx"])
      expect(readFileSync(join(APP, f), "utf8"), f).toContain(
        "<title>{ERROR_TITLE}</title>",
      );
    expect(
      readFileSync(join(__dirname, "../../src/lib/error-copy.ts"), "utf8"),
    ).toMatch(/ERROR_TITLE = `Error · \$\{brand\.name\}`/);
  });

  it("leaves the landing its description and its question as the h1", () => {
    const landing = readFileSync(join(APP, LANDING_METADATA), "utf8");
    expect(metadataOf(landing)).toMatch(/^\s{2}description,/m);
    const hero = readFileSync(
      join(__dirname, "../../src/features/landing/Hero.tsx"),
      "utf8",
    );
    expect(hero).toMatch(
      /<h1[^>]*>\s*<span>¿Ya está<\/span> <span>mi carro\?<\/span>/,
    );
  });
});
