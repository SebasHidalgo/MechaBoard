import { MagnifyingGlass } from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";
import { connection } from "next/server";
import { KeptForm } from "@/components/kept-form";
import { NotFoundHere } from "@/components/page-answers";
import { ActionForm } from "@/components/ui/action-form";
import { Notice } from "@/components/ui/notice";
import { PageHeader } from "@/components/ui/page-header";
import { Region, RegionList, RegionTitle } from "@/components/ui/region";
import { AnswerToast } from "@/components/ui/toast";
import { refusalToast } from "@/lib/answer";
import { fold } from "@/lib/vehicle-form";
import { carriedAnswer } from "@/server/actions/carry";
import { adminSession, adminTitle } from "@/server/modules/admin/access";
import {
  catalogMakes,
  type CatalogMatch,
  type TypedEntry,
  typedEntry,
  typedText,
} from "@/server/modules/admin/catalog";
import { matchEntryAction, plainEntryAction } from "../../../catalog-actions";
import { namesHref } from "../../../catalog-hrefs";
import { Card, Empty } from "../../parts";
import { FormButton } from "../FormButton";
import {
  decisionWords,
  mismatchWords,
  nameOf,
  quoted,
  times,
  typedWith,
  typeName,
  vehiclesWords,
} from "../words";
import { AddForm } from "./AddForm";
import { SearchField } from "./SearchField";

export const generateMetadata = adminTitle({
  title: "Decidir",
});

export const instant = false;

// One group typed: is it a name the catalog has, does it join it, or neither (docs/f2.md, "The catalog").
export default async function Page({
  params,
  searchParams,
}: PageProps<"/admin/catalogo/[entry]">) {
  await connection();
  const gate = await adminSession();
  if (!gate.ok) return null;
  const q = await searchParams;
  const query = typeof q.buscar === "string" ? q.buscar.slice(0, 120) : "";
  const [found, makes, answer] = await Promise.all([
    typedEntry(gate.ctx, (await params).entry, query),
    catalogMakes(gate.ctx),
    carriedAnswer(q),
  ]);
  if (!found)
    return (
      <NotFoundHere
        back={{ href: "/admin/catalogo", label: "Ver el catálogo" }}
      />
    );
  const { entry, matches, listed, becomes } = found;
  // One typed with no type has no «Agregarlo», which says every other's.
  const loose = entry.answer || entry.type ? null : refusalToast(answer);
  const known =
    makes.find((m) => m.id === entry.makeId) ??
    makes.find((m) => fold(m.name) === fold(entry.makeOther ?? ""));
  return (
    <div className="grid gap-8 md:gap-10">
      {loose && <AnswerToast {...loose} stamp={answer} />}
      <PageHeader
        back={
          entry.answer
            ? { href: "/admin/catalogo/decididos", label: "Decididos" }
            : { href: "/admin/catalogo", label: "Catálogo" }
        }
        title={typedText(entry)}
        lead={`${typeName(entry.type)}. Lo escribieron ${times(entry.seen)}, ${typedWith(entry)}.`}
      />
      {entry.answer ? (
        <Decided
          entry={entry}
          becomes={becomes}
          listed={listed}
          answer={answer}
        />
      ) : (
        <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_24rem]">
          <Region className="grid min-w-0 gap-4">
            <div>
              <RegionTitle className="font-display text-app-title font-extrabold">
                ¿Ya está en el catálogo?
              </RegionTitle>
              <p className="mt-1 text-ink-muted">
                Los nombres más parecidos. Si es uno de estos, no se agrega
                nada.
              </p>
            </div>
            <SearchField
              action={`/admin/catalogo/${entry.entry}`}
              query={query || typedText(entry)}
            />
            {matches.length ? (
              <RegionList className="divide-y-2 divide-border-subtle overflow-hidden rounded-panel border-2 border-border-strong bg-surface-raised">
                {matches.map((m) => (
                  <Match key={m.modelId ?? m.makeId} entry={entry} match={m} />
                ))}
              </RegionList>
            ) : (
              <Empty icon={MagnifyingGlass}>
                El catálogo no tiene un nombre parecido.
              </Empty>
            )}
          </Region>
          <div className="grid gap-6">
            {entry.type ? (
              <Card title="Agregarlo">
                <KeptForm owner={gate.user.id} answer={answer}>
                  <AddForm
                    entry={entry.entry}
                    shown={entry.seq}
                    make={known?.name ?? entry.makeOther ?? ""}
                    model={entry.modelOther ?? ""}
                    makes={makes.map((m) => m.name)}
                    kind={quoted(entry.type)}
                    makeAlone={!entry.modelOther}
                  />
                </KeptForm>
              </Card>
            ) : (
              <Notice>
                Se escribió sin tipo de vehículo: no se puede agregar, solo
                decir cuál es o dejarlo de lado.
              </Notice>
            )}
            <Region className="grid gap-3 rounded-panel border-2 border-border-strong bg-surface-paper p-5 sm:p-6">
              <RegionTitle className="font-display text-app-title font-extrabold">
                Ninguna de las dos
              </RegionTitle>
              <p className="text-ink-muted">
                Si no es una marca ni un modelo, déjelo de lado: no entra al
                catálogo y sale de esta lista.
              </p>
              <ActionForm action={plainEntryAction} className="grid">
                <Hidden entry={entry} />
                <input type="hidden" name="answer" value="set_aside" />
                <FormButton variant="outline">Dejar de lado</FormButton>
              </ActionForm>
            </Region>
            <p className="text-app-label text-ink-muted">
              Al publicarse, los vehículos guardados con este texto pasan al
              nombre que usted elija, si se ofrece para{" "}
              {entry.type ? quoted(entry.type) : "su tipo"}, y su historial lo
              dice. Si lo deja de lado, conservan lo que escribieron.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

const Hidden = ({ entry }: { entry: TypedEntry }) => (
  <>
    <input type="hidden" name="entry" value={entry.entry} />
    <input type="hidden" name="shown" value={entry.seq} />
  </>
);

// A name the catalog has; for a type that does not offer it yet, whether to.
function Match({
  entry,
  match: m,
}: {
  entry: TypedEntry;
  match: CatalogMatch;
}) {
  const name = nameOf(m.make, m.model);
  const kind = quoted(entry.type);
  const reason = `tipo-${m.modelId ?? m.makeId}`;
  const mismatch = mismatchWords(m, entry.type);
  return (
    <li className="px-4 py-3 sm:px-5">
      <ActionForm
        action={matchEntryAction}
        className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1"
      >
        <Hidden entry={entry} />
        {m.modelId ? (
          <input type="hidden" name="modelId" value={m.modelId} />
        ) : (
          <input type="hidden" name="makeId" value={m.makeId} />
        )}
        <div className="min-w-0">
          <p className="font-bold">{name}</p>
          {entry.type && m.offered && (
            <p className="text-app-label text-ink-muted">
              Se ofrece para {kind}
            </p>
          )}
        </div>
        <FormButton variant="outline" size="sm" aria-label={`Es este: ${name}`}>
          Es este
        </FormButton>
        {mismatch && (
          <div className="col-span-2 grid gap-1">
            <p id={reason} className="text-app-label text-ink-muted">
              {mismatch}{" "}
              {m.modelId ? (
                <>
                  Si este modelo también se vende como {kind}, marque «Ofrecerlo
                  también…»; si no, déjelo así: los vehículos conservan lo que
                  escribieron.
                </>
              ) : (
                "Los vehículos conservan lo que escribieron."
              )}
            </p>
            {m.modelId && (
              <label className="-mx-2 flex min-h-tap cursor-pointer items-center gap-3 rounded-control px-2 text-app-label font-semibold hover:bg-surface-sunken">
                <input
                  type="checkbox"
                  name="offer"
                  value="1"
                  aria-label={`Ofrecer ${name} también para ${kind}`}
                  aria-describedby={reason}
                  className="size-5 shrink-0 accent-surface-inverse"
                />
                <span>Ofrecerlo también para {kind}</span>
              </label>
            )}
          </div>
        )}
      </ActionForm>
    </li>
  );
}

function Decided({
  entry,
  becomes,
  listed,
  answer,
}: {
  entry: TypedEntry;
  becomes: CatalogMatch | undefined;
  listed: boolean;
  answer: Awaited<ReturnType<typeof carriedAnswer>>;
}) {
  // Matched and left as it was: nothing moves, and why.
  const mismatch =
    becomes && !entry.offered && mismatchWords(becomes, entry.type);
  return (
    <div className="grid max-w-3xl gap-4">
      <Notice
        tone={entry.moved ? "success" : "info"}
        title={decisionWords(entry)}
      >
        {vehiclesWords(entry)}
        {mismatch && ` ${mismatch}`}
        {mismatch &&
          becomes.modelId &&
          !entry.applied &&
          ` Si este modelo también se vende como ${quoted(entry.type)}, deshaga la respuesta y marque «Ofrecerlo también…».`}
        {!entry.applied ? (
          entry.moved &&
          " Si deshace la respuesta, los que ya pasaron no vuelven atrás."
        ) : listed && entry.toMakeId && entry.toModelId ? (
          <>
            {" "}
            Esta respuesta no se puede deshacer. El nombre se corrige o se quita{" "}
            <Link
              href={namesHref(entry.toMakeId, { name: entry.toModelId })}
              className="font-bold underline"
            >
              en Nombres
            </Link>
            .
          </>
        ) : (
          " Esta respuesta no se puede deshacer."
        )}
      </Notice>
      {!entry.applied && (
        <ActionForm action={plainEntryAction} answer={answer}>
          <Hidden entry={entry} />
          <input type="hidden" name="answer" value="undone" />
          <FormButton variant="outline">Deshacer la respuesta</FormButton>
        </ActionForm>
      )}
    </div>
  );
}
