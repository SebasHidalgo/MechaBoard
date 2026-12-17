import { Warning } from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";
import { VehicleDrawing } from "@/components/domain/vehicle-drawing/VehicleDrawing";
import { belongingShown, belongingsShown } from "@/lib/belongings";
import { type Correctable, isCorrectable } from "@/lib/corrections";
import { phoneShown, plateShown } from "@/lib/customer-display";
import { damagesShown, kindLabel, zoneLabel } from "@/lib/damage";
import { Badge } from "@/components/ui/badge";
import { LAST_STEP, type Missing, readingShown, STEPS } from "@/lib/reception";
import { cn } from "@/lib/utils";
import type { Draft } from "@/server/modules/receptions/receptions";
import { rowClass, termClass } from "../clientes/parts";
import { ownerName } from "./parts";

/** What a reception holds, as a draft's steps and a received one's page show it. */
type Shown = Pick<
  Draft,
  | "step"
  | "vehicle"
  | "broughtByName"
  | "broughtByPhone"
  | "reported"
  | "odometerKm"
  | "odometerUnreadable"
  | "fuel"
  | "fuelUnreadable"
  | "drawing"
  | "damages"
  | "belongings"
  | "belongingsNote"
> & { owner: { name: string | null } };

/** A step's line in the summary that fills itself (R8): what it holds so far, or nothing yet; a phone never broken at its hyphen. */
export function summaryOf(d: Shown, n: number): React.ReactNode {
  const saved = n <= d.step;
  if (n === LAST_STEP) return "";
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
  return readingShown(d) || (saved ? "Nada anotado" : "");
}

/** A required step a draft still lacks, in the step's own words (R8, F2-H3). */
export const missingLine = (m: Missing) => `Falta anotar ${m.what}.`;

/** Each step before receiving, a row each: the marks by their number on the drawing, the belongings a line each; a draft's rows open their step, a received one's their correction. */
export function Recorded({
  shown: d,
  edit,
  missing = [],
}: {
  shown: Shown;
  // A draft's required steps still without their answer; a received reception keeps what it had (F2-H3).
  missing?: Missing[];
  // Each row's link after the plate's: a draft's «Cambiar», a received one's «Corregir» for whoever may correct it, named for where it goes.
  edit?: {
    label: string;
    href: (n: Correctable) => string;
    name?: (n: Correctable) => string;
  };
}) {
  return (
    <dl className="divide-y-2 divide-border-subtle overflow-hidden rounded-control border-2 border-border-strong bg-surface-raised">
      {STEPS.filter((s) => s.n !== LAST_STEP).map((s) => {
        const lacks = missing.find((m) => m.n === s.n);
        return (
          // «Cambiar» on the step's own line, its target over the row's padding, nothing painted under the value: the value takes the row's whole width.
          <div key={s.n} className={rowClass}>
            <dt
              className={cn(
                termClass,
                "flex items-center justify-between gap-3",
              )}
            >
              <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                {s.title}
                {lacks && (
                  <Badge tone="wait" size="sm" tail={false} icon={Warning}>
                    Falta
                  </Badge>
                )}
              </span>
              {edit && isCorrectable(s.n) && (
                <Link
                  href={edit.href(s.n)}
                  aria-label={edit.name?.(s.n) ?? `${edit.label}: ${s.title}`}
                  className="-my-3 -mr-3 inline-flex min-h-tap shrink-0 items-center rounded-pill px-3 text-app-label font-bold text-ink underline underline-offset-4 hover:decoration-2 focus-visible:outline-3 focus-visible:outline-focus"
                >
                  {edit.label}
                </Link>
              )}
            </dt>
            {s.n === 5 && d.damages?.length ? (
              // Each mark by its number on the drawing.
              <dd className="grid gap-4 pb-2 sm:grid-cols-[minmax(0,13rem)_minmax(0,1fr)] sm:items-start">
                <VehicleDrawing
                  drawing={d.drawing}
                  marks={d.damages}
                  className="mx-auto w-full max-w-52"
                />
                <ol className="grid gap-2">
                  {d.damages.map((m, i) => (
                    <li key={m.zone} className="flex items-start gap-2.5">
                      <span
                        aria-hidden="true"
                        className="grid size-7 shrink-0 place-items-center rounded-pill bg-danger numeric text-app-label font-bold text-danger-ink"
                      >
                        {i + 1}
                      </span>
                      <span className="grid min-w-0 gap-0.5 pt-0.5">
                        <span className="font-semibold break-words">
                          {zoneLabel(m.zone)}: {kindLabel(m.kind).toLowerCase()}
                        </span>
                        {m.note && (
                          <span className="text-app-label break-words text-ink-muted">
                            {m.note}
                          </span>
                        )}
                      </span>
                    </li>
                  ))}
                </ol>
              </dd>
            ) : s.n === 6 && (d.belongings?.length || d.belongingsNote) ? (
              // Each thing on its line, then the note.
              <dd className="grid gap-1.5 pb-1">
                {d.belongings && (
                  <ul className="grid gap-0.5 font-semibold break-words">
                    {d.belongings.length === 0 ? (
                      <li>{belongingsShown(d.belongings)}</li>
                    ) : (
                      d.belongings.map((b) => (
                        <li key={b.item}>{belongingShown(b)}</li>
                      ))
                    )}
                  </ul>
                )}
                {d.belongingsNote && (
                  <p className="text-app-label break-words whitespace-pre-line text-ink-muted">
                    Nota: {d.belongingsNote}
                  </p>
                )}
              </dd>
            ) : lacks ? (
              // Half a reading is shown, with what it still lacks under it.
              s.n === 4 &&
              readingShown(d) && (
                <dd className="font-semibold">{readingShown(d)}</dd>
              )
            ) : (
              <dd className="font-semibold break-words whitespace-pre-line">
                {summaryOf(d, s.n) || "Nada anotado"}
              </dd>
            )}
            {lacks && (
              <dd className="text-app-label font-semibold text-ink">
                {missingLine(lacks)}
              </dd>
            )}
          </div>
        );
      })}
    </dl>
  );
}
