import { CaretDown, CheckCircle } from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";
import { connection } from "next/server";
import { moved } from "@/components/page-answers";
import { ActionForm } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { Region, RegionList, RegionTitle } from "@/components/ui/region";
import { AnswerToast } from "@/components/ui/toast";
import { refusalToast } from "@/lib/answer";
import { cn } from "@/lib/utils";
import { carriedAnswer } from "@/server/actions/carry";
import { adminSession, adminTitle } from "@/server/modules/admin/access";
import { catalogCounts } from "@/server/modules/admin/catalog";
import { restRightAction } from "../../../catalog-actions";
import { namesHref } from "../../../catalog-hrefs";
import { Empty } from "../../parts";
import { CatalogHead } from "../CatalogHead";
import { FormButton } from "../FormButton";
import { NameRow } from "./NameRow";

export const generateMetadata = adminTitle({
  title: "Nombres del catálogo",
});

export const instant = false;

const one = (v: string | string[] | undefined) =>
  typeof v === "string" ? v : undefined;

// The names no second source confirms, a make at a time: each is right, corrected or removed (docs/f2.md, "The catalog").
export default async function Page({
  searchParams,
}: PageProps<"/admin/catalogo/nombres">) {
  await connection();
  const gate = await adminSession();
  if (!gate.ok) return null;
  const q = await searchParams;
  const counts = await catalogCounts(gate.ctx);
  const { makes, left, total } = counts.names;
  const answer = await carriedAnswer(q);
  const asked = one(q.marca);
  const at = makes.findIndex((m) => m.id === asked);
  // The address names its make, so the last answer over it never swaps the list for the next one's.
  if (!asked && counts.names.first)
    return moved(
      namesHref(counts.names.first),
      "Lo llevamos a la primera marca que falta.",
    );
  const make = makes[at];
  const next = [
    ...makes.slice(at + 1),
    ...makes.slice(0, Math.max(0, at)),
  ].find((m) => m.left);
  const correcting = one(q.corregir);
  // The answer belongs to the name it was over; to the page when that name is not on it.
  const over =
    answer?.ok === false ? (answer.values?.name ?? correcting) : null;
  const owned = make?.names.some((n) => n.id === over);
  const loose = owned ? null : refusalToast(answer);
  const rest = make?.names.filter((n) => !n.answer) ?? [];
  return (
    <div className="grid gap-8 md:gap-10">
      {loose && <AnswerToast {...loose} stamp={answer} />}
      <CatalogHead
        here="Nombres"
        lead="Nombres del catálogo que ninguna otra fuente confirma, marca por marca. Diga de cada uno si está bien, corríjalo o quítelo."
        counts={counts}
      />
      {make ? (
        <Region className="grid items-start gap-4 lg:grid-cols-[17rem_minmax(0,1fr)] lg:gap-8">
          <div className="grid gap-4">
            <div>
              <RegionTitle className="font-display text-app-figure font-extrabold text-balance">
                {make.name}
              </RegionTitle>
              <p
                aria-live="polite"
                className="mt-1 text-app-label text-ink-muted"
              >
                {make.left ? (
                  <>
                    {make.left === 1 ? "Queda " : "Quedan "}
                    <Count left={make.left} of={make.names.length} />
                  </>
                ) : (
                  "Marca lista"
                )}
                . En todo el catálogo {left === 1 ? "queda " : "quedan "}
                <Count left={left} of={total} />.
              </p>
            </div>
            {!make.known && make.left > 0 && (
              <Notice>
                Ninguna otra fuente conoce esta marca. Si no existe, quite todos
                sus nombres: la marca se va con el último.
              </Notice>
            )}
            <Makes key={make.id} makes={makes} current={make.id} />
          </div>
          <div className="grid min-w-0 gap-4">
            <RegionList className="divide-y-2 divide-border-subtle overflow-hidden rounded-panel border-2 border-border-strong bg-surface-raised">
              {make.names.map((n) => (
                <NameRow
                  key={n.id}
                  owner={gate.user.id}
                  make={make.id}
                  name={n}
                  answer={n.id === over ? answer : null}
                  correcting={n.id === correcting}
                />
              ))}
            </RegionList>
            <div className="flex flex-wrap items-center justify-end gap-3">
              {rest.length > 0 && (
                <ActionForm action={restRightAction} className="max-sm:flex-1">
                  <input type="hidden" name="make" value={make.id} />
                  <input
                    type="hidden"
                    name="names"
                    value={rest.map((n) => `${n.id}:${n.seq}`).join(",")}
                  />
                  <FormButton variant="outline" className="w-full">
                    {rest.length === 1
                      ? "El que queda está bien"
                      : `Los ${rest.length} que quedan están bien`}
                  </FormButton>
                </ActionForm>
              )}
              {next && (
                <Button
                  asChild
                  variant={make.left ? "ghost" : "primary"}
                  className="max-sm:flex-1"
                >
                  <Link href={namesHref(next.id)}>
                    {make.left ? "Saltar a" : "Seguir con"} {next.name}
                  </Link>
                </Button>
              )}
            </div>
            {!left && (
              <Notice
                tone="success"
                title="No queda ningún nombre por revisar."
              >
                Lo que corrigió y lo que quitó llega a los talleres con la
                próxima versión del catálogo.
              </Notice>
            )}
          </div>
        </Region>
      ) : makes.length ? (
        <Notice tone="warning">
          Esa marca no tiene nombres por revisar.{" "}
          <Link href="/admin/catalogo/nombres" className="font-bold underline">
            Ver la primera que tiene
          </Link>
          .
        </Notice>
      ) : (
        <Empty icon={CheckCircle}>
          Todos los nombres del catálogo están confirmados.
        </Empty>
      )}
    </div>
  );
}

// In the display face, as the tab's count: the text face's zero is slashed, and in small print «606» reads as «666» (F2-M).
const Count = ({ left, of }: { left: number; of: number }) => (
  <span className="font-display text-app-body font-extrabold text-ink">
    {left} de {of}
  </span>
);

// Every make with a name to review, one tap away; closed, so the names come first.
function Makes({
  makes,
  current,
}: {
  makes: { id: string; name: string; left: number }[];
  current: string;
}) {
  return (
    <details className="group rounded-panel border-2 border-border-strong bg-surface-paper">
      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 rounded-panel px-4 font-bold hover:bg-surface-sunken focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus [&::-webkit-details-marker]:hidden">
        Las {makes.length} marcas
        <CaretDown
          aria-hidden="true"
          weight="bold"
          className="size-4 transition-transform duration-(--duration-fast) group-open:rotate-180 motion-reduce:transition-none"
        />
      </summary>
      <ul className="grid max-h-96 overflow-y-auto border-t-2 border-border-subtle p-2 max-lg:sm:grid-cols-2">
        {[...makes]
          .sort((a, b) => a.name.localeCompare(b.name, "es"))
          .map((m) => (
            <li key={m.id}>
              <Link
                href={namesHref(m.id)}
                aria-current={m.id === current ? "true" : undefined}
                className={cn(
                  "flex min-h-tap items-center justify-between gap-3 rounded-control px-2 hover:bg-surface-sunken focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-focus",
                  m.id === current && "font-bold",
                )}
              >
                <span className="min-w-0">{m.name}</span>
                <span className="numeric text-app-label text-ink-muted">
                  {m.left ? `${m.left}` : "Lista"}
                </span>
              </Link>
            </li>
          ))}
      </ul>
    </details>
  );
}
