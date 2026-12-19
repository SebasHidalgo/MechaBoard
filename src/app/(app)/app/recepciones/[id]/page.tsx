import { Prohibit } from "@phosphor-icons/react/dist/ssr";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { PlateBadge } from "@/components/domain/plate-badge";
import { LiveRefresh } from "@/components/live/live";
import { NotFoundHere } from "@/components/page-answers";
import { ShopShown } from "@/components/session-guard";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { PageHeader } from "@/components/ui/page-header";
import { crDay, promisedShown, receptionNumber } from "@/lib/acceptance";
import { dayShown } from "@/lib/calendar";
import {
  CORRECT_TITLE,
  correctHref,
  correctionSides,
  momentShown,
  PART_TITLE,
  voidHref,
} from "@/lib/corrections";
import { plateShown } from "@/lib/customer-display";
import { LAST_STEP } from "@/lib/reception";
import { cn } from "@/lib/utils";
import { requireShopSession } from "@/server/auth/session";
import { withThumbs } from "@/server/modules/receptions/photos";
import { receptionById } from "@/server/modules/receptions/receptions";
import { liveSince, topics } from "@/shared/live";
import { roleName } from "@/shared/roles";
import { Heading, Row, rowClass, termClass } from "../../clientes/parts";
import { AddPhoto } from "../../recibir/AddPhoto";
import { ownerName } from "../../recibir/parts";
import { Recorded } from "../../recibir/Recorded";

export const metadata: Metadata = {
  title: "Recepción",
  robots: { index: false },
};
export const instant = false;

// A sentence ends once, as the hour already ends with a period.
const ended = (s: string) => (s.endsWith(".") ? s : `${s}.`);
const GONE = "Alguien que ya no está";

const link =
  "inline-flex min-h-tap items-center justify-self-start font-bold break-words underline underline-offset-4 focus-visible:outline-3 focus-visible:outline-focus";
const correct =
  "-my-3 -mr-3 inline-flex min-h-tap shrink-0 items-center rounded-pill px-3 text-app-label font-bold text-ink underline underline-offset-4 hover:decoration-2 focus-visible:outline-3 focus-visible:outline-focus";

// A received reception (F2-H): what was recorded, the promise and the acceptance, read only, for every member (R12); contacts for the roles that see them. F2-H2: its corrections, «Corregir» for whoever may, and voiding.
export default async function Page({
  params,
}: PageProps<"/app/recepciones/[id]">) {
  await connection();
  const read = liveSince();
  const { ctx } = await requireShopSession();
  const { id } = await params;
  const r = await receptionById(ctx, id);
  if (!r) return <NotFoundHere />;
  const plate = plateShown(r.vehicle.plate, r.vehicle.noPlate);
  const accepted = r.accepted;
  const open = r.correctionClosed === null;
  // What reception may do, and until when, said under «Lo anotado».
  const hint =
    ctx.role === "reception"
      ? open
        ? `Puede corregir esta recepción hoy; desde mañana, solo ${roleName("admin")} o el ${roleName("owner")}.`
        : r.correctionClosed === "plazo"
          ? `${roleName("reception")} corrige solo el día en que se recibió. Para corregirla, pídaselo a ${roleName("admin")} o al ${roleName("owner")}.`
          : null
      : null;
  return (
    <div className="grid gap-8 md:gap-10">
      <ShopShown shopId={ctx.shopId} />
      {/* Its own corrections and voiding, its vehicle's line, and its customer's erasure; every member hears the customers' topic. */}
      <LiveRefresh
        topic={topics.customers(ctx.shopId)}
        since={read}
        ids={[r.id, r.vehicle.id, ...(r.owner.id ? [r.owner.id] : [])]}
      />
      <PageHeader
        back={{ href: "/app", label: "Inicio" }}
        title={
          <span className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <span className="numeric">
              Recepción {receptionNumber(r.number)}
            </span>
            {r.voided && " "}
            {r.voided && (
              <Badge tone="error" tail={false} icon={Prohibit}>
                Anulada
              </Badge>
            )}
          </span>
        }
        lead={ended(`Recibido el ${momentShown(r.receivedAt)}`)}
      />
      {r.voided && (
        <Notice tone="danger" title="Esta recepción está anulada">
          <span className="grid gap-1">
            <span className="numeric">
              {ended(
                `La anuló ${r.voided.by ?? GONE.toLowerCase()} el ${momentShown(r.voided.at)}`,
              )}
            </span>
            {r.voided.reason && (
              <span className="break-words whitespace-pre-line">
                Motivo: {r.voided.reason}
              </span>
            )}
          </span>
        </Notice>
      )}
      {r.keptUntil && (
        <Notice title="Respaldo de esta recepción">
          <span className="numeric">
            {`Los datos del cliente se borraron. Lo que reportó, las notas, quién aceptó y las fotos se guardan como respaldo hasta el ${dayShown(crDay(r.keptUntil))}, y solo los ven el ${roleName("owner")} y ${roleName("admin")}.`}
          </span>
        </Notice>
      )}
      <div className="grid items-start gap-8 lg:grid-cols-[24rem_minmax(0,1fr)] lg:gap-10">
        <section aria-labelledby="entrega" className="grid gap-4">
          <Heading id="entrega">Entrega</Heading>
          <div className="overflow-hidden rounded-control border-2 border-border-strong bg-surface-raised">
            <dl className="divide-y-2 divide-border-subtle">
              <div className={rowClass}>
                <dt
                  className={cn(
                    termClass,
                    "flex items-center justify-between gap-3",
                  )}
                >
                  Se lo prometió para
                  {open && (
                    <Link
                      href={correctHref(r.id, LAST_STEP)}
                      className={correct}
                      aria-label={CORRECT_TITLE[LAST_STEP]}
                    >
                      Corregir
                    </Link>
                  )}
                </dt>
                <dd className="numeric text-app-field font-bold">
                  {promisedShown(r.promisedAt, new Date())}
                </dd>
              </div>
              <Row term="Vehículo">
                <Link
                  href={`/app/vehiculos/${r.vehicle.id}`}
                  className="inline-flex min-h-tap items-center gap-3 rounded-control focus-visible:outline-3 focus-visible:outline-focus"
                >
                  <PlateBadge size="sm" plate={plate} />
                  <span className="font-semibold break-words underline underline-offset-4">
                    {r.vehicle.line}
                  </span>
                </Link>
              </Row>
              <Row term="Cliente">
                {r.owner.name ? (
                  <Link href={`/app/clientes/${r.owner.id}`} className={link}>
                    {r.owner.name}
                  </Link>
                ) : (
                  <span className="font-semibold">{ownerName(r.owner)}</span>
                )}
              </Row>
              <Row term="Aceptación">
                <span className="numeric break-words">
                  {ended(
                    [
                      accepted.by
                        ? `${accepted.by} aceptó en el mostrador`
                        : "El cliente aceptó en el mostrador",
                      accepted.staff && `, con ${accepted.staff}`,
                      accepted.at && `, el ${momentShown(accepted.at)}`,
                    ]
                      .filter(Boolean)
                      .join(""),
                  )}
                </span>
              </Row>
            </dl>
            <figure className="grid gap-1.5 border-t-2 border-border-subtle bg-surface-paper px-5 py-4">
              <figcaption className="text-app-label text-ink-muted">
                Lo que aceptó, versión{" "}
                <span className="numeric">{accepted.version}</span>
              </figcaption>
              <blockquote className="break-words">{accepted.text}</blockquote>
            </figure>
          </div>
        </section>
        <div className="grid gap-8 md:gap-10">
          <section aria-labelledby="anotado" className="grid gap-4">
            <Heading id="anotado">Lo anotado</Heading>
            <Recorded
              shown={{
                ...r,
                step: LAST_STEP,
                photos: await withThumbs(r.photos, ctx, { received: true }),
              }}
              edit={
                open
                  ? {
                      label: "Corregir",
                      href: (n) => correctHref(r.id, n),
                      name: (n) => CORRECT_TITLE[n],
                    }
                  : undefined
              }
            />
            {hint && (
              <p className="max-w-[62ch] text-app-label text-ink-muted">
                {hint}
              </p>
            )}
            {open && (
              <AddPhoto
                shopId={ctx.shopId}
                receptionId={r.id}
                extras={r.photos.filter((p) => p.slot === "extra").length}
              />
            )}
          </section>
          {r.corrections.length > 0 && (
            <section aria-labelledby="correcciones" className="grid gap-4">
              <Heading id="correcciones" count={r.corrections.length}>
                Correcciones
              </Heading>
              <ol className="divide-y-2 divide-border-subtle overflow-hidden rounded-control border-2 border-border-strong bg-surface-raised">
                {r.corrections.map((c) => {
                  const sides = correctionSides({
                    ...c,
                    drawing: r.drawing,
                    erased: r.erased,
                    restricted: r.restricted,
                  });
                  return (
                    <li key={c.id} className="grid gap-2 px-4 py-3.5">
                      <p className="grid gap-0.5">
                        <span className="font-bold">{PART_TITLE[c.part]}</span>
                        <span className="numeric text-app-meta text-ink-muted">
                          {c.by ?? GONE}, el {momentShown(c.at)}
                        </span>
                      </p>
                      {sides.note ? (
                        <p className="text-app-label text-ink-muted">
                          {sides.note}
                        </p>
                      ) : (
                        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1">
                          <dt className="text-app-label text-ink-muted">
                            Antes
                          </dt>
                          <dd className="break-words whitespace-pre-line text-ink-muted">
                            {sides.before}
                          </dd>
                          <dt className="text-app-label font-semibold">
                            Después
                          </dt>
                          <dd className="font-semibold break-words whitespace-pre-line">
                            {sides.after}
                          </dd>
                        </dl>
                      )}
                    </li>
                  );
                })}
              </ol>
            </section>
          )}
        </div>
      </div>
      {r.canVoid && (
        <section
          aria-labelledby="anular"
          className="grid justify-items-start gap-3 border-t-2 border-border-subtle pt-6"
        >
          <h2
            id="anular"
            className="font-display text-app-title font-extrabold"
          >
            Anular
          </h2>
          <p className="max-w-[62ch] text-ink-muted">
            Si se recibió por error, anúlela. Conserva su número, que no se usa
            de nuevo, y lo que se anotó queda para consulta.
          </p>
          <Link
            href={voidHref(r.id)}
            className={buttonVariants({
              variant: "outline",
              size: "md",
              className:
                "w-full border-danger text-danger hover:bg-surface-raised sm:w-auto",
            })}
          >
            Anular recepción
          </Link>
        </section>
      )}
    </div>
  );
}
