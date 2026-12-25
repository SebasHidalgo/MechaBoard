import {
  CheckCircle,
  Clock,
  DownloadSimple,
} from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";
import { connection } from "next/server";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { adminSession, adminTitle } from "@/server/modules/admin/access";
import {
  catalogCounts,
  TYPED_MOST,
  typedText,
} from "@/server/modules/admin/catalog";
import type { NameUnderReview } from "@/shared/catalog";
import { namesHref } from "../../../catalog-hrefs";
import { Card, Empty } from "../../parts";
import { CatalogHead } from "../CatalogHead";
import { Group } from "../parts";
import { decisionWords, typeName } from "../words";

export const generateMetadata = adminTitle({
  title: "Decididos",
});

export const instant = false;

const NAMES: [(n: NameUnderReview) => boolean, one: string, many: string][] = [
  [(n) => n.answer === "corrected", "nombre se corrige", "nombres se corrigen"],
  [(n) => n.answer === "removed", "nombre se quita", "nombres se quitan"],
];

// What is decided, what of it waits for the next version, and the file that makes it (docs/f2.md, "The catalog").
export default async function Page() {
  await connection();
  const gate = await adminSession();
  if (!gate.ok) return null;
  const counts = await catalogCounts(gate.ctx);
  const { decided, waiting, names } = counts;
  const answered = names.makes.flatMap((m) => m.names.filter((n) => n.answer));
  const next = answered.filter((n) => n.waits);
  return (
    <div className="grid gap-8 md:gap-10">
      <CatalogHead
        here="Decididos"
        lead="Lo que ya respondió. Una respuesta se puede deshacer mientras no esté publicada; un nombre publicado se corrige o se quita en Nombres."
        counts={counts}
      />
      {waiting > 0 && (
        <Card title="Falta publicarlo">
          <p className="max-w-[62ch]">
            {waiting === 1
              ? "1 respuesta espera la próxima versión del catálogo."
              : `${waiting} respuestas esperan la próxima versión del catálogo.`}{" "}
            Descargue el archivo: con él se arma esa versión. Cuando se publica,
            los talleres la ven
            {decided.some((e) => e.waits) &&
              " y los vehículos guardados con esos textos pasan a su nombre"}
            . Si después cambia una respuesta, descárguelo de nuevo.
          </p>
          {next.length > 0 && (
            <ul className="grid gap-1 numeric">
              {NAMES.map(([is, one, many]) => {
                const n = next.filter(is).length;
                return (
                  n > 0 && (
                    <li key={one}>
                      {n} {n === 1 ? one : many}
                    </li>
                  )
                );
              })}
            </ul>
          )}
          <div>
            <Button asChild>
              <a href="/admin/catalogo/decididos/archivo" download>
                <DownloadSimple aria-hidden="true" weight="bold" />
                Descargar lo decidido
              </a>
            </Button>
          </div>
        </Card>
      )}
      {decided.length > TYPED_MOST && (
        <Notice>
          Aquí están las últimas {TYPED_MOST} respuestas; las demás siguen en
          Registro.
        </Notice>
      )}
      {[...Map.groupBy(decided.slice(0, TYPED_MOST), (e) => e.type)].map(
        ([type, list]) => (
          <Group key={type} title={typeName(type)} count={list.length}>
            {list.map((e) => (
              <li
                key={e.entry}
                className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-3 sm:px-5"
              >
                <div className="min-w-0">
                  <p className="font-bold">{typedText(e)}</p>
                  <p className="text-app-label text-ink-muted">
                    {decisionWords(e)}
                  </p>
                  {(e.waits || e.moved) && (
                    <p className="mt-1.5">
                      <Badge
                        size="sm"
                        tail={false}
                        tone={e.moved ? "ok" : "wait"}
                        icon={e.moved ? CheckCircle : Clock}
                      >
                        {e.moved ? "Publicado" : "Falta publicarlo"}
                      </Badge>
                    </p>
                  )}
                </div>
                <Button asChild variant="outline" size="sm">
                  <Link
                    href={`/admin/catalogo/${e.entry}`}
                    aria-label={`Ver: ${typedText(e)}`}
                  >
                    Ver
                  </Link>
                </Button>
              </li>
            ))}
          </Group>
        ),
      )}
      {[...Map.groupBy(answered, (n) => n.makeId)].length > 0 && (
        <Group title="Nombres" count={answered.length}>
          {[...Map.groupBy(answered, (n) => n.makeId)].map(([make, list]) => (
            <li
              key={make}
              className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-3 sm:px-5"
            >
              <div className="min-w-0">
                <p className="font-bold">{list[0].make}</p>
                <p className="text-app-label text-ink-muted">
                  {list.map((n) => n.name).join(", ")}
                </p>
              </div>
              <Button asChild variant="outline" size="sm">
                <Link
                  href={namesHref(make)}
                  aria-label={`Ver: ${list[0].make}`}
                >
                  Ver
                </Link>
              </Button>
            </li>
          ))}
        </Group>
      )}
      {!decided.length && !answered.length && (
        <Empty icon={CheckCircle}>Todavía no ha respondido nada.</Empty>
      )}
    </div>
  );
}
