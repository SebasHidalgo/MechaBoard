import { Warning } from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";
import { VehicleDrawing } from "@/components/domain/vehicle-drawing/VehicleDrawing";
import { belongingShown, belongingsShown } from "@/lib/belongings";
import { type Correctable, isCorrectable } from "@/lib/corrections";
import { phoneShown, plateShown } from "@/lib/customer-display";
import { damagesShown, kindLabel, zoneLabel } from "@/lib/damage";
import { Badge } from "@/components/ui/badge";
import { PhotoLink, PhotoViewer } from "@/components/ui/photo-viewer";
import {
  GUIDED_PHOTOS,
  isGuided,
  photoName,
  type ShownPhoto,
} from "@/lib/photos";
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
  | "photosNoneReason"
> & {
  owner: { name: string | null };
  // A received reception whose erased customer's words this role may not read (R16).
  restricted?: boolean;
  // A page's photos carry their thumbnails; the stepper's line only counts them.
  photos: (Omit<ShownPhoto, "thumb"> & { thumb?: string | null })[];
};

// «Las cinco fotos · 2 de daños · 1 más», or why none were taken.
function photosLine(d: Shown) {
  if (d.photosNoneReason)
    return `No se pudieron tomar fotos: ${d.photosNoneReason}`;
  const guided = d.photos.filter((p) => isGuided(p.slot)).length;
  const damage = d.photos.filter((p) => p.slot === "damage").length;
  const extra = d.photos.filter((p) => p.slot === "extra").length;
  if (!d.photos.length) return "";
  return [
    guided === GUIDED_PHOTOS
      ? "Las cinco fotos"
      : `${guided} de ${GUIDED_PHOTOS} fotos`,
    damage && `${damage} de daños`,
    extra && `${extra} más`,
  ]
    .filter(Boolean)
    .join(" · ");
}

// What an erased customer's step says to a role that may not read the evidence kept (R16).
const RESTRICTED = "Restringido: lo ven solo Dueño y Administración.";

/** A step's line in the summary that fills itself (R8): what it holds so far, or nothing yet; a phone never broken at its hyphen. */
export function summaryOf(d: Shown, n: number): React.ReactNode {
  const saved = n <= d.step;
  const empty = d.restricted ? RESTRICTED : saved ? "Nada anotado" : "";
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
  if (n === 3) return d.reported ?? empty;
  if (n === 7) return photosLine(d) || empty;
  if (n === 5) return damagesShown(d.damages).replaceAll("\n", " · ") || empty;
  if (n === 6)
    return (
      [belongingsShown(d.belongings).replaceAll("\n", " · "), d.belongingsNote]
        .filter(Boolean)
        .join(" · ") || empty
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
  // The reception's photos in step order, each opened large over the page (F2-I2).
  const viewed = d.photos.flatMap((p) =>
    p.thumb === undefined
      ? []
      : [
          {
            id: p.id,
            name: photoName(p),
            thumb: p.thumb,
            href: `/app/fotos/${p.id}`,
          },
        ],
  );
  return (
    <PhotoViewer photos={viewed}>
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
                    {d.damages.map((m, i) => {
                      const photo = d.photos.find(
                        (p) => p.slot === "damage" && p.zone === m.zone,
                      );
                      return (
                        <li key={m.zone} className="flex items-start gap-2.5">
                          <span
                            aria-hidden="true"
                            className="grid size-7 shrink-0 place-items-center rounded-pill bg-danger numeric text-app-label font-bold text-danger-ink"
                          >
                            {i + 1}
                          </span>
                          <span className="grid min-w-0 flex-1 gap-0.5 pt-0.5">
                            <span className="font-semibold break-words">
                              {zoneLabel(m.zone)}:{" "}
                              {kindLabel(m.kind).toLowerCase()}
                            </span>
                            {m.note && (
                              <span className="text-app-label break-words text-ink-muted">
                                {m.note}
                              </span>
                            )}
                          </span>
                          {photo && photo.thumb !== undefined && (
                            <PhotoLink
                              id={photo.id}
                              href={`/app/fotos/${photo.id}`}
                              label={`Abrir la foto: ${photoName(photo)}`}
                              className="block w-16 shrink-0 overflow-hidden rounded-plate border-2 border-border-strong bg-surface-sunken focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus"
                            >
                              {photo.thumb ? (
                                // eslint-disable-next-line @next/next/no-img-element -- a short-lived link to a private file, never optimised
                                <img
                                  src={photo.thumb}
                                  alt=""
                                  className="aspect-[4/3] w-full object-cover"
                                />
                              ) : (
                                <span className="grid aspect-[4/3] place-items-center text-app-meta text-ink-muted">
                                  Foto
                                </span>
                              )}
                            </PhotoLink>
                          )}
                        </li>
                      );
                    })}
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
              ) : s.n === 7 && d.photos.some((p) => p.thumb !== undefined) ? (
                // Each photo small; the full one only when opened (R9).
                <dd className="grid gap-2 pb-1">
                  {d.photosNoneReason && (
                    <p className="font-semibold break-words whitespace-pre-line">
                      {photosLine(d)}
                    </p>
                  )}
                  <ul className="grid grid-cols-2 gap-x-3 gap-y-3 sm:grid-cols-3 xl:grid-cols-5">
                    {d.photos.map((p) => {
                      const name = photoName(p);
                      return (
                        <li
                          key={p.id}
                          className="grid min-w-0 content-start gap-1"
                        >
                          <PhotoLink
                            id={p.id}
                            href={`/app/fotos/${p.id}`}
                            label={`Abrir la foto: ${name}`}
                            className="block min-w-0 overflow-hidden rounded-control border-2 border-border-strong bg-surface-sunken focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus"
                          >
                            {p.thumb ? (
                              // eslint-disable-next-line @next/next/no-img-element -- a short-lived link to a private file, never optimised
                              <img
                                src={p.thumb}
                                alt=""
                                className="aspect-[4/3] w-full object-cover"
                              />
                            ) : (
                              <span className="grid aspect-[4/3] place-items-center text-app-meta text-ink-muted">
                                Ver la foto
                              </span>
                            )}
                          </PhotoLink>
                          <span className="text-app-meta font-semibold break-words">
                            {name}
                          </span>
                          {p.seen === false && (
                            <span className="text-app-meta text-ink-muted">
                              Agregada después de aceptar
                            </span>
                          )}
                        </li>
                      );
                    })}
                  </ul>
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
    </PhotoViewer>
  );
}
