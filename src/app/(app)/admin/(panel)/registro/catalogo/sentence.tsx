import { TrailText } from "@/components/ui/trail-text";
import { line, linked, unknownEvent, type Line } from "@/lib/line";
import type { CatalogLogEntry } from "@/server/modules/admin/catalog";
import { nameOf, quoted } from "../../catalogo/words";

// What was typed links to its page, where its answer is.
function catalogLine(e: CatalogLogEntry): Line {
  const who = e.actorName ?? "Alguien que ya no está";
  const typed = linked(`«${e.was}»`, e.entry && `/admin/catalogo/${e.entry}`);
  const name = nameOf(e.makeName, e.modelName);
  const old = nameOf(e.makeName, e.was);
  switch (e.answer) {
    case "added":
      return e.was === name
        ? line`${who} agregó ${typed} al catálogo, para ${quoted(e.type)}.`
        : line`${who} agregó «${name}» al catálogo, para ${quoted(e.type)}. Lo habían escrito ${typed}.`;
    case "matched":
      return e.offered
        ? line`${who} respondió que ${typed} es ${name}, y lo ofrece también para ${quoted(e.type)}.`
        : line`${who} respondió que ${typed} es ${name}.`;
    case "set_aside":
      return line`${who} dejó de lado ${typed}.`;
    case "undone":
      return e.entry
        ? line`${who} deshizo la respuesta sobre ${typed}.`
        : line`${who} deshizo la respuesta sobre el nombre ${old}.`;
    case "right":
      return line`${who} dijo que el nombre ${old} está bien.`;
    case "corrected":
      return line`${who} corrigió el nombre ${old}: pasa a ser ${name}.`;
    case "removed":
      return line`${who} quitó del catálogo el nombre ${old}.`;
    default:
      return unknownEvent(who);
  }
}

export const catalogSentence = (e: CatalogLogEntry) => (
  <TrailText line={catalogLine(e)} />
);
