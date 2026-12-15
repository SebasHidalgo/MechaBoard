import { Check, X } from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";
import { LiveRefresh } from "@/components/live/live";
import { belongingsShown } from "@/lib/belongings";
import { phoneShown, plateShown } from "@/lib/customer-display";
import { damagesShown } from "@/lib/damage";
import {
  FUEL_LEVELS,
  kmShown,
  STEPS,
  stepHref,
  SUMMARY,
} from "@/lib/reception";
import { cn } from "@/lib/utils";
import { topics } from "@/shared/live";
import type { Draft } from "@/server/modules/receptions/receptions";
import { DiscardDraft } from "./DiscardDraft";
import { PresenceLine } from "./ReceptionLive";
import { StepTitle } from "./StepTitle";
import { ownerName } from "./parts";

/** A step's line in the summary that fills itself (R8): what it holds so far, or nothing yet; a phone never broken at its hyphen. */
export function summaryOf(d: Draft, n: number): React.ReactNode {
  const saved = n <= d.step;
  if (n === 1)
    return `${plateShown(d.vehicle.plate, d.vehicle.noPlate)}, ${d.vehicle.line}`;
  if (n === 2)
    return (
      <>
        {ownerName(d.owner)}
        {d.broughtByName && ` · Lo trae ${d.broughtByName}`}
        {d.broughtByName && d.broughtByPhone && (
          <>
            ,{" "}
            <span className="whitespace-nowrap">
              {phoneShown(d.broughtByPhone)}
            </span>
          </>
        )}
      </>
    );
  if (n === 3) return d.reported ?? (saved ? "Nada anotado" : "");
  if (n === 5)
    return (
      damagesShown(d.damages).replaceAll("\n", " · ") ||
      (saved ? "Nada anotado" : "")
    );
  if (n === 6)
    return (
      [belongingsShown(d.belongings).replaceAll("\n", " · "), d.belongingsNote]
        .filter(Boolean)
        .join(" · ") || (saved ? "Nada anotado" : "")
    );
  const fuel = FUEL_LEVELS.find((f) => f.value === d.fuel);
  const read = [
    d.odometerKm !== null && kmShown(d.odometerKm),
    fuel && `Combustible: ${fuel.label}`,
  ].filter(Boolean);
  return read.length ? read.join(" · ") : saved ? "Nada anotado" : "";
}

const outLink =
  "inline-flex min-h-tap items-center gap-1 rounded-pill px-2 font-bold text-ink-muted hover:text-ink focus-visible:outline-3 focus-visible:outline-focus";

// Recibir's one page (F2-F4, as the prototype): the steps beside the card on a computer, the count and the bar on a phone.
export function Frame({
  draft,
  current,
  title,
  lead,
  shopId,
  since,
  children,
}: {
  // None yet in step 1: the plate's search, or an unknown plate's vehicle.
  draft: Draft | null;
  // A step, or the summary (`SUMMARY`).
  current: number;
  title: string;
  lead: string;
  shopId: string;
  // When a draft's page read: its vehicle and owner are heard from then.
  since?: number;
  children: React.ReactNode;
}) {
  const last = STEPS.length;
  // No draft yet: nothing to keep. A draft stays in «En curso» on Inicio.
  const out = (
    <>
      <X aria-hidden="true" weight="bold" className="size-4.5" />
      {draft ? "Salir" : "Cancelar"}
    </>
  );
  return (
    // The page's end clears the fixed «Atrás» and «Seguir»: under md the shell's own room does.
    <div className="items-start md:pb-12 lg:grid lg:grid-cols-[19.5rem_minmax(0,1fr)] lg:gap-10 lg:pb-0">
      {/* A step hears its vehicle too: its type (step 5's drawing), its plate, its owner, edited from another screen. */}
      {draft && since !== undefined && (
        <LiveRefresh
          topic={topics.customers(shopId)}
          since={since}
          ids={[draft.vehicle.id, draft.owner.id]}
        />
      )}
      <aside className="grid gap-4 lg:sticky lg:top-6">
        <div className="flex items-center justify-between gap-3">
          <h1 className="sr-only font-display text-app-title font-extrabold lg:not-sr-only">
            Recibir un vehículo
          </h1>
          <Link href="/app" className={cn(outLink, "hidden lg:inline-flex")}>
            {out}
          </Link>
        </div>
        <ol aria-label="Pasos" className="hidden gap-1 lg:grid">
          {STEPS.map((s) => {
            const at = s.n === current;
            // A step seen can be opened again (R8); the next one only by «Seguir».
            const open = !!draft && s.n <= draft.step + 1 && !at;
            const done = !!draft && s.n <= draft.step;
            const line = draft ? summaryOf(draft, s.n) : "";
            const inner = (
              <>
                <span
                  aria-hidden="true"
                  className={cn(
                    "grid size-8 shrink-0 place-items-center rounded-pill border-2 numeric text-app-label font-bold",
                    at
                      ? "border-border-strong bg-accent text-accent-ink"
                      : done
                        ? "border-border-strong bg-surface-inverse text-ink-inverse"
                        : "border-border-field bg-surface-paper text-ink-muted",
                  )}
                >
                  {done && !at ? (
                    <Check weight="bold" className="size-4" />
                  ) : (
                    s.n
                  )}
                </span>
                <span className="grid min-w-0 gap-0.5 pt-1">
                  <span
                    className={cn(
                      "leading-tight font-bold",
                      !open && !at && "text-ink-muted",
                    )}
                  >
                    {s.title}
                  </span>
                  {line && !at && (
                    <span className="line-clamp-2 text-app-meta break-words text-ink-muted">
                      {line}
                    </span>
                  )}
                </span>
              </>
            );
            const row =
              "flex min-h-tap w-full items-start gap-3 rounded-control px-2.5 py-2";
            return (
              <li key={s.n}>
                {open ? (
                  <Link
                    href={stepHref(draft.id, s.n)}
                    className={cn(
                      row,
                      "transition-colors duration-(--duration-fast) hover:bg-surface-paper focus-visible:outline-3 focus-visible:outline-offset-1 focus-visible:outline-focus",
                    )}
                  >
                    {inner}
                  </Link>
                ) : (
                  <div
                    aria-current={at ? "step" : undefined}
                    className={cn(row, at && "bg-surface-raised")}
                  >
                    {inner}
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      </aside>

      <section
        aria-labelledby="step-title"
        className="grid min-w-0 content-start gap-4"
      >
        <div className="grid gap-3 lg:hidden">
          <div className="flex items-center justify-between gap-3">
            <p className="numeric font-bold">
              {current < SUMMARY ? `Paso ${current} de ${last}` : "Resumen"}
            </p>
            <Link href="/app" className={cn(outLink, "-mr-2")}>
              {out}
            </Link>
          </div>
          <div
            aria-hidden="true"
            className="grid auto-cols-fr grid-flow-col gap-1"
          >
            {STEPS.map((s) => (
              <span
                key={s.n}
                className={cn(
                  "h-1.5 rounded-pill",
                  s.n === current
                    ? "bg-accent outline-[1.5px] outline-border-strong"
                    : s.n < current
                      ? "bg-surface-inverse"
                      : "bg-border-subtle",
                )}
              />
            ))}
          </div>
        </div>
        <PresenceLine />
        <div className="grid gap-5 lg:rounded-panel lg:border-2 lg:border-border-strong lg:bg-surface-raised lg:p-7">
          <header className="grid gap-1.5">
            {current < SUMMARY && (
              <p className="hidden numeric text-app-label font-bold text-ink-muted lg:block">
                Paso {current} de {last}
              </p>
            )}
            <StepTitle at={`${draft?.id ?? ""}:${current}`}>{title}</StepTitle>
            <p className="text-ink-muted">{lead}</p>
          </header>
          <div className="grid min-w-0 gap-5">{children}</div>
        </div>
        {draft && (
          <div>
            <DiscardDraft
              shopId={shopId}
              receptionId={draft.id}
              revision={draft.revision}
              plate={plateShown(draft.vehicle.plate, draft.vehicle.noPlate)}
            />
          </div>
        )}
      </section>
    </div>
  );
}
