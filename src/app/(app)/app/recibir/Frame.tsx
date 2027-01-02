import { CaretDown, Check, Warning, X } from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";
import { NoticePlace } from "@/components/arriving-notice";
import { LiveRefresh } from "@/components/live/live";
import { DefaultSubmit } from "@/components/ui/default-submit";
import { plateShown } from "@/lib/customer-display";
import {
  type Missing,
  missingOf,
  MOVE,
  nextStep,
  placeOf,
  STEPS,
  stepHref,
} from "@/lib/reception";
import { cn } from "@/lib/utils";
import { topics } from "@/shared/live";
import type { Draft } from "@/server/modules/receptions/receptions";
import { Region } from "@/components/ui/region";
import { DiscardDraft } from "./DiscardDraft";
import { PresenceLine } from "./ReceptionLive";
import { missingLine, summaryOf } from "./Recorded";
import { StepTitle } from "./StepTitle";

const outLink =
  "inline-flex min-h-tap items-center gap-1 rounded-pill px-2 font-bold text-ink-muted hover:text-ink focus-visible:outline-3 focus-visible:outline-focus";

// Each step of the flow, the ones seen open: with a step's form on the page, choosing one sends it (a move, F2-I3); otherwise a link.
function StepList({
  draft,
  current,
  missing,
  form,
  className,
}: {
  draft: Draft | null;
  current: number;
  missing: Missing[];
  form?: string;
  className: string;
}) {
  return (
    <ol aria-label="Pasos" className={className}>
      {STEPS.map((s) => {
        const at = s.n === current;
        // A step seen can be opened again (R8); the next one only by «Seguir».
        const open = !!draft && s.n <= nextStep(draft.step) && !at;
        const done = !!draft && s.n <= draft.step;
        const lacks = missing.find((m) => m.n === s.n);
        const line = lacks
          ? missingLine(lacks)
          : draft
            ? summaryOf(draft, s.n)
            : "";
        const inner = (
          <>
            <span
              aria-hidden="true"
              className={cn(
                "grid size-8 shrink-0 place-items-center rounded-pill border-2 numeric text-app-label font-bold",
                at
                  ? "border-border-strong bg-accent text-accent-ink"
                  : lacks
                    ? "border-warning bg-warning-soft text-ink"
                    : done
                      ? "border-border-strong bg-surface-inverse text-ink-inverse"
                      : "border-border-field bg-surface-paper text-ink-muted",
              )}
            >
              {lacks && !at ? (
                <Warning weight="bold" className="size-4" />
              ) : done && !at ? (
                <Check weight="bold" className="size-4" />
              ) : (
                placeOf(s.n)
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
                <span
                  className={cn(
                    "line-clamp-2 text-app-meta",
                    lacks ? "font-semibold text-ink" : "text-ink-muted",
                  )}
                >
                  {line}
                </span>
              )}
            </span>
          </>
        );
        const row =
          "flex min-h-tap w-full items-start gap-3 rounded-control px-2.5 py-2 text-left";
        const opens = cn(
          row,
          "transition-colors duration-(--duration-fast) hover:bg-surface-paper focus-visible:outline-3 focus-visible:outline-offset-1 focus-visible:outline-focus",
        );
        return (
          <li key={s.n}>
            {open && form ? (
              <>
                {/* While a new customer is written, the steps are links: that form asks before one leaves it. */}
                <button
                  type="submit"
                  form={form}
                  name={MOVE}
                  value={s.n}
                  formNoValidate
                  className={cn(
                    opens,
                    "cursor-pointer group-has-[[data-new-owner]]/pasos:hidden",
                  )}
                >
                  {inner}
                </button>
                <Link
                  href={stepHref(draft.id, s.n)}
                  className={cn(
                    opens,
                    "hidden group-has-[[data-new-owner]]/pasos:flex",
                  )}
                >
                  {inner}
                </Link>
              </>
            ) : open ? (
              <Link href={stepHref(draft.id, s.n)} className={opens}>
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
  );
}

// Recibir's one page (F2-F4, as the prototype): the steps beside the card on a computer; on a phone the count and the bar, the steps under the count.
export function Frame({
  draft,
  current,
  title,
  lead,
  shopId,
  since,
  form,
  children,
}: {
  // None yet in step 1: the plate's search, or an unknown plate's vehicle.
  draft: Draft | null;
  // A built step's number (`STEPS`).
  current: number;
  title: React.ReactNode;
  lead: string;
  shopId: string;
  // When a draft's page read: its vehicle and owner are heard from then.
  since?: number;
  // The step's form (steps 2 to 7): the list of steps sends it.
  form?: string;
  children: React.ReactNode;
}) {
  const last = STEPS.length;
  // A required step without its answer (marks off a type changed since; F2-H3) is marked until answered.
  const missing = draft ? missingOf(draft) : [];
  // No draft yet: nothing to keep. A draft stays in «En curso» on the board's page.
  const out = (
    <>
      <X aria-hidden="true" weight="bold" className="size-4.5" />
      {draft ? "Salir" : "Cancelar"}
    </>
  );
  return (
    // The page's end clears the fixed «Atrás» and «Seguir»: under md the shell's own room does.
    <div className="group/pasos items-start md:pb-12 lg:grid lg:grid-cols-[12rem_minmax(0,1fr)] lg:gap-6 lg:pb-0 xl:grid-cols-[19.5rem_minmax(0,1fr)] xl:gap-10">
      {/* Enter in a field is «Seguir»: the form's first button, ahead of the list's. */}
      {form && <DefaultSubmit form={form} />}
      {/* A step hears its vehicle too: its type (step 5's drawing), its plate, its owner, edited from another screen. */}
      {draft && since !== undefined && (
        <LiveRefresh
          topic={topics.customers(shopId)}
          since={since}
          ids={[draft.vehicle.id, draft.owner.id]}
        />
      )}
      <aside className="grid gap-4 lg:sticky lg:top-6">
        <div className="flex items-center justify-between gap-3 lg:max-xl:flex-col lg:max-xl:items-start lg:max-xl:gap-0">
          <h1 className="sr-only font-display text-app-title font-extrabold lg:not-sr-only">
            Recibir un vehículo
          </h1>
          <Link href="/app" className={cn(outLink, "hidden lg:inline-flex")}>
            {out}
          </Link>
        </div>
        <StepList
          draft={draft}
          current={current}
          missing={missing}
          form={form}
          className="hidden gap-1 lg:grid"
        />
      </aside>

      <Region className="grid min-w-0 content-start gap-4">
        <NoticePlace>
          <div className="relative grid gap-3 lg:hidden">
            {/* Its own row's end holds «Salir»; the steps open under the count, a new step closed again. */}
            <details key={current} className="group">
              <summary className="-ml-2 flex min-h-tap w-fit cursor-pointer list-none items-center gap-1.5 rounded-pill px-2 font-bold hover:bg-surface-sunken focus-visible:outline-3 focus-visible:outline-focus [&::-webkit-details-marker]:hidden">
                <span className="numeric">
                  Paso {placeOf(current)} de {last}
                </span>
                <span className="sr-only">: ver los pasos</span>
                <CaretDown
                  aria-hidden="true"
                  weight="bold"
                  className="size-4 transition-transform duration-(--duration-fast) group-open:rotate-180 motion-reduce:transition-none"
                />
              </summary>
              <StepList
                draft={draft}
                current={current}
                missing={missing}
                form={form}
                className="mt-2 grid gap-1 rounded-panel border-2 border-border-strong bg-surface p-2"
              />
            </details>
            {/* Between the count and «Salir», both of a known width. */}
            <PresenceLine className="absolute top-0 right-17 left-29 min-h-tap justify-center" />
            <Link
              href="/app"
              className={cn(outLink, "absolute top-0 -right-2")}
            >
              {out}
            </Link>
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
                      : missing.some((m) => m.n === s.n)
                        ? "bg-warning"
                        : s.n < current
                          ? "bg-surface-inverse"
                          : "bg-border-subtle",
                  )}
                />
              ))}
            </div>
          </div>
          <div className="grid gap-5 lg:rounded-panel lg:border-2 lg:border-border-strong lg:bg-surface-raised lg:p-7">
            <header className="grid gap-1.5">
              <div className="hidden h-5 items-center justify-between gap-6 text-app-label font-bold lg:flex">
                <p className="shrink-0 numeric text-ink-muted">
                  Paso {placeOf(current)} de {last}
                </p>
                <PresenceLine />
              </div>
              <StepTitle at={`${draft?.id ?? ""}:${current}`}>
                {title}
              </StepTitle>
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
        </NoticePlace>
      </Region>
    </div>
  );
}
