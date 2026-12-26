import { VEHICLE_TYPE_LABEL } from "@/lib/customer-display";
import type { CatalogMatch, TypedEntry } from "@/server/modules/admin/catalog";

// The catalog's words (docs/f2.md, "The catalog"); a type is null only in a row older than F2-G3.
export const typeName = (type: TypedEntry["type"]) =>
  type ? VEHICLE_TYPE_LABEL[type] : "Sin tipo de vehículo";

/** A type inside a sentence, as the forms quote it. */
export const quoted = (type: TypedEntry["type"]) => `«${typeName(type)}»`;

export const times = (n: number) => (n === 1 ? "1 vez" : `${n} veces`);

/** The field it was typed in, as the vehicle's form names it. */
export const typedWith = (e: Pick<TypedEntry, "make">) =>
  e.make ? `con «Otro modelo» de ${e.make}` : "con «Otra marca»";

export const nameOf = (make: string | null, model: string | null) =>
  [make, model].filter(Boolean).join(" ");

const kinds = new Intl.ListFormat("es", { type: "conjunction" });

/** Why a name the catalog has changes nothing for a group: its type does not offer it (DANOS3); null when it does. */
export function mismatchWords(m: CatalogMatch, type: TypedEntry["type"]) {
  if (!type || m.offered) return null;
  const what = m.modelId ? "El" : "La marca";
  return `${what} ${nameOf(m.make, m.model)} está en el catálogo como ${kinds.format(m.types.map(quoted))}, no como ${quoted(type)}. Puede que el taller eligiera mal el tipo.`;
}

/** What was decided of a group, and whether the catalog has it. */
export function decisionWords(e: TypedEntry) {
  const name = nameOf(e.toMake, e.toModel);
  const kind = quoted(e.type);
  switch (e.answer) {
    case "added":
      return e.applied
        ? `${name} ya está en el catálogo, para ${kind}.`
        : `Se agrega ${name}, para ${kind}.`;
    case "matched":
      if (!e.offered) return `Es ${name}, que ya está en el catálogo.`;
      return e.applied
        ? `Es ${name}, que ya se ofrece también para ${kind}.`
        : `Es ${name}, y se ofrecerá también para ${kind}.`;
    default:
      return "Quedó de lado: no entra al catálogo.";
  }
}

/** What the vehicles saved with a group's text do, before and after the deploy that publishes its answer. */
export function vehiclesWords(e: TypedEntry) {
  const those = `los vehículos guardados con este texto${e.type ? "" : " cuyo tipo lo ofrece"}`;
  const to =
    e.toModel && (e.modelOther || e.answer === "matched")
      ? "ese nombre"
      : e.toModel
        ? "esa marca, y al modelo solo si el texto lo dice"
        : "esa marca";
  if (e.waits)
    return `Cuando se publique la próxima versión del catálogo, ${
      e.answer === "added" || e.offered ? "los talleres lo ven y " : ""
    }${those} pasan a ${to}.`;
  if (e.moved)
    return `Ya se publicó: ${those} pasaron a ${to}.${
      e.type ? " Los que se guarden después pasan con la próxima versión." : ""
    }`;
  return `No cambia nada en los talleres: ${
    e.answer === "matched" && e.type
      ? `no se ofrece para ${quoted(e.type)}, así que `
      : ""
  }los vehículos conservan lo que escribieron.`;
}
