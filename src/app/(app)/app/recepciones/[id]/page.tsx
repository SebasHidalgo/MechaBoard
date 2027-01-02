import { Hourglass, Prohibit } from "@phosphor-icons/react/dist/ssr";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { OrderStateChip } from "@/components/domain/order-state-chip";
import { PlateBadge } from "@/components/domain/plate-badge";
import { KeptForm } from "@/components/kept-form";
import { LiveRefresh } from "@/components/live/live";
import { NotFoundHere } from "@/components/page-answers";
import { ShopShown } from "@/components/session-guard";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { PageHeader } from "@/components/ui/page-header";
import { crDay, estimateShown, receptionNumber } from "@/lib/acceptance";
import { brand } from "@/lib/brand";
import { atStart, dayLong } from "@/lib/calendar";
import {
  CORRECT_TITLE,
  correctHref,
  correctionSides,
  ended,
  momentShown,
  PART_TITLE,
  voidHref,
} from "@/lib/corrections";
import { plateShown } from "@/lib/customer-display";
import { orderHref, orderNumber } from "@/lib/orders";
import { estimateHref, LAST_STEP } from "@/lib/reception";
import { cn } from "@/lib/utils";
import { newFormToken } from "@/server/actions/once";
import { requireShopSession } from "@/server/auth/session";
import { linkPanel } from "@/server/modules/receptions/links";
import { withThumbs } from "@/server/modules/receptions/photos";
import { receptionById } from "@/server/modules/receptions/receptions";
import { liveSince, topics } from "@/shared/live";
import { roleName } from "@/shared/roles";
import { Region, RegionTitle } from "@/components/ui/region";
import { Heading, Row } from "../../clientes/parts";
import { AddPhoto } from "../../recibir/AddPhoto";
import { ownerName } from "../../recibir/parts";
import { Recorded } from "../../recibir/Recorded";
import { CustomerLink } from "./CustomerLink";
import { LinkEmailForm } from "./LinkEmailForm";

export const metadata: Metadata = {
  title: "Recepción",
  robots: { index: false },
};
export const instant = false;

const GONE = "Alguien que ya no está";

const link =
  "inline-flex min-h-tap items-center justify-self-start font-bold underline underline-offset-4 focus-visible:outline-3 focus-visible:outline-focus";
const listClass =
  "divide-y-2 divide-border-subtle overflow-hidden rounded-control border-2 border-border-strong bg-surface-raised";

// Who accepted, how and when: at the counter, or through the link with the code sent to that email (F2-J4); the email only for the roles that see contacts.
function acceptedLine(a: {
  via: string | null;
  by: string | null;
  staff?: string | null;
  at: Date | null;
  email: string | null;
}) {
  const who = a.by ?? "El cliente";
  return [
    a.via === "link"
      ? `${who} aceptó por enlace${a.email ? `, con un código enviado a ${a.email}` : ""}`
      : `${who} aceptó en el mostrador${a.staff ? `, con ${a.staff}` : ""}`,
    a.at && `, el ${momentShown(a.at)}`,
  ]
    .filter(Boolean)
    .join("");
}

// A received reception (F2-H): what was recorded, the estimated date and the acceptance, read only, for every member (R12); contacts for the roles that see them. F2-H2: its corrections, «Corregir» for whoever may, and voiding. F2-J3: the date set after the diagnosis, and the acceptance pending through the link.
export default async function Page({
  params,
}: PageProps<"/app/recepciones/[id]">) {
  await connection();
  const read = liveSince();
  const { ctx } = await requireShopSession();
  const { id } = await params;
  const [r, links] = await Promise.all([
    receptionById(ctx, id),
    linkPanel(ctx, id),
  ]);
  if (!r) return <NotFoundHere />;
  const now = new Date();
  const liveLink = links?.lines.find((l) => !l.revokedAt && l.expiresAt > now);
  const plate = plateShown(r.vehicle.plate, r.vehicle.noPlate);
  const accepted = r.accepted;
  // Still waiting for the customer: voided or erased, nothing accepts it any more.
  const pending = accepted.pending && !r.voided && !r.erased;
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
  // Each estimated date set, the acceptance through the link and each lock of one (F2-J5, for the roles that see it), newest first, with who and when.
  const history = [
    ...r.estimates.map((e) => ({
      key: e.id,
      what: `Fecha estimada: ${estimateShown(e.at, now)}`,
      who: e.by ?? GONE,
      at: e.setAt,
    })),
    ...(accepted.via === "link" && accepted.at
      ? [
          {
            key: "aceptada",
            what: "Aceptó por enlace",
            who: accepted.by ?? "El cliente",
            at: accepted.at,
          },
        ]
      : []),
    ...(links?.lines ?? []).flatMap((l) =>
      l.lockedAt
        ? [
            {
              key: `bloqueo-${l.id}`,
              what: "Enlace bloqueado por intentos fallidos",
              who: "Después de 10 códigos equivocados seguidos",
              at: l.lockedAt,
            },
          ]
        : [],
    ),
  ].sort((a, b) => b.at.getTime() - a.at.getTime());
  // The link the customer holds now; its dates are its line's, below.
  const live = liveLink && {
    id: liveLink.id,
    locked: liveLink.lockedAt !== null,
  };
  // Send, resend, copy and revoke, or the email the link needs first (F2-J4), and each link made: in the acceptance while it waits, apart after.
  const linkActions = links && (
    <>
      {!links.email && !links.closed ? (
        <>
          <p className="max-w-[62ch] font-semibold">
            Hace falta el correo del cliente: ahí le llega el código para abrir
            el enlace.
          </p>
          <KeptForm
            owner={`${ctx.profileId}:${ctx.shopId}`}
            name="correo-enlace"
          >
            <LinkEmailForm
              shopId={ctx.shopId}
              receptionId={r.id}
              customerId={r.owner.id}
            />
          </KeptForm>
          {live && (
            <CustomerLink
              shopId={ctx.shopId}
              receptionId={r.id}
              formToken={newFormToken()}
              live={live}
              before
              closed={null}
              whatsapp={links.whatsapp}
              revokeOnly
            />
          )}
        </>
      ) : (
        <CustomerLink
          shopId={ctx.shopId}
          receptionId={r.id}
          formToken={newFormToken()}
          live={live ?? null}
          before={links.lines.length > 0}
          closed={
            links.closed === "anulada"
              ? "La recepción está anulada: no se le crea un enlace, y el que tenga el cliente lo dice."
              : links.closed === "borrado"
                ? "El cliente se borró: su recepción ya no lleva enlace."
                : null
          }
          whatsapp={links.whatsapp}
        />
      )}
      {links.lines.length > 0 && (
        <ol aria-label="Enlaces creados" className={cn(listClass, "w-full")}>
          {links.lines.map((l) => (
            <li key={l.id} className="grid gap-0.5 px-4 py-3">
              <span className="numeric font-semibold">
                {ended(
                  `Lo creó ${l.madeBy ?? GONE.toLowerCase()} el ${momentShown(l.madeAt)}`,
                )}
              </span>
              <span className="numeric text-app-label text-ink-muted">
                {l.revokedAt
                  ? ended(
                      `${l.replaced ? "Reemplazado" : "Revocado"} por ${l.revokedBy ?? GONE.toLowerCase()} el ${momentShown(l.revokedAt)}`,
                    )
                  : l.expiresAt > now && l.lockedAt
                    ? ended(
                        `Bloqueado por intentos fallidos el ${momentShown(l.lockedAt)}`,
                      )
                    : l.expiresAt > now
                      ? `Activo: vence el ${dayLong(crDay(l.expiresAt))}.`
                      : `Venció el ${dayLong(crDay(l.expiresAt))}.`}
              </span>
            </li>
          ))}
        </ol>
      )}
    </>
  );
  return (
    <div className="grid gap-8 md:gap-10">
      <ShopShown shopId={ctx.shopId} />
      {/* Its own corrections, estimates, acceptance and voiding, its vehicle's line, and its customer's erasure; every member hears the customers' topic. */}
      <LiveRefresh
        topic={topics.customers(ctx.shopId)}
        since={read}
        ids={[r.id, r.vehicle.id, ...(r.owner.id ? [r.owner.id] : [])]}
      />
      <PageHeader
        back={{ href: "/app", label: "La pizarra" }}
        title={
          <span className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <span className="numeric">
              Recepción {receptionNumber(r.number)}
            </span>
            {(r.voided || pending) && " "}
            {r.voided && (
              <Badge tone="error" tail={false} icon={Prohibit}>
                Anulada
              </Badge>
            )}
            {pending && (
              <Badge tone="wait" tail={false} icon={Hourglass}>
                Pendiente de aceptación
              </Badge>
            )}
          </span>
        }
        lead={ended(`Recibida el ${momentShown(r.receivedAt)}`)}
      />
      {r.voided && (
        <Notice tone="danger" title="Queda solo para consulta">
          <span className="grid gap-1">
            <span className="numeric">
              {ended(
                `La anuló ${r.voided.by ?? GONE.toLowerCase()} el ${momentShown(r.voided.at)}`,
              )}
            </span>
            {r.voided.reason && (
              <span className="whitespace-pre-line">
                Motivo: {r.voided.reason}
              </span>
            )}
          </span>
        </Notice>
      )}
      {pending && (
        <Notice tone="warning" title="El cliente aún no acepta">
          {links
            ? "Se recibió sin el cliente: acepta en su enlace, donde revisa lo anotado, escribe su nombre y toca «Acepto». Envíeselo desde «Aceptación», en «Entrega»."
            : `Se recibió sin el cliente: acepta en su enlace, donde revisa lo anotado y escribe su nombre. Se lo envía ${roleName("reception")}, ${roleName("admin")} o el ${roleName("owner")}.`}
        </Notice>
      )}
      {accepted.pending && r.erased && !r.voided && (
        // Its acceptance can never come: the page says why (F2-K).
        <Notice title="Quedó sin aceptar">
          Los datos del cliente se borraron antes de que la aceptara, así que ya
          no se puede aceptar. Queda para consulta.
        </Notice>
      )}
      {r.keptUntil && (
        <Notice title="Respaldo de esta recepción">
          <span className="numeric">
            {`Los datos del cliente se borraron. Lo que reportó, las notas, quién aceptó y las fotos se guardan como respaldo hasta el ${dayLong(crDay(r.keptUntil))}, y solo los ven el ${roleName("owner")} y ${roleName("admin")}.`}
          </span>
        </Notice>
      )}
      <div className="grid items-start gap-8 lg:grid-cols-[24rem_minmax(0,1fr)] lg:gap-10">
        <div className="grid gap-8 md:gap-10">
          <Region className="grid gap-4">
            <Heading>Entrega</Heading>
            <div className="overflow-hidden rounded-control border-2 border-border-strong bg-surface-raised">
              <dl className="divide-y-2 divide-border-subtle">
                <Row term="Fecha estimada">
                  {r.promisedAt ? (
                    <span className="numeric text-app-field font-bold">
                      {atStart(estimateShown(r.promisedAt, now))}
                    </span>
                  ) : (
                    <span className="font-semibold">
                      {/* Voided, or its customer erased: none is coming (F2-K2). */}
                      {r.voided || r.erased
                        ? "Quedó sin fecha estimada."
                        : "Se la informamos después del diagnóstico."}
                    </span>
                  )}
                  {r.estimateClosed === null && (
                    <Link
                      href={estimateHref(r.id)}
                      className={cn(link, "-mb-2.5")}
                    >
                      {r.promisedAt
                        ? "Cambiar fecha estimada"
                        : "Poner fecha estimada"}
                    </Link>
                  )}
                </Row>
                {r.order && (
                  <Row term="Orden de trabajo">
                    <span className="-my-2.5 flex flex-wrap items-center gap-x-4">
                      <Link
                        href={orderHref(r.order.id)}
                        className={cn(link, "numeric")}
                      >
                        {orderNumber(r.number)}
                      </Link>
                      {r.voided ? (
                        <span className="font-semibold">
                          Anulada con la recepción.
                        </span>
                      ) : (
                        <OrderStateChip state={r.order.state} size="sm" />
                      )}
                    </span>
                  </Row>
                )}
                <Row term="Vehículo">
                  <Link
                    href={`/app/vehiculos/${r.vehicle.id}`}
                    className="-my-2.5 inline-flex min-h-tap items-center gap-3 rounded-control focus-visible:outline-3 focus-visible:outline-focus"
                  >
                    <PlateBadge size="sm" plate={plate} />
                    <span className="font-semibold underline underline-offset-4">
                      {r.vehicle.line}
                    </span>
                  </Link>
                </Row>
                <Row term="Cliente">
                  {r.owner.name ? (
                    <Link
                      href={`/app/clientes/${r.owner.id}`}
                      className={cn(link, "-my-2.5")}
                    >
                      {r.owner.name}
                    </Link>
                  ) : (
                    <span className="font-semibold">{ownerName(r.owner)}</span>
                  )}
                </Row>
                {pending ? (
                  // While it waits, the link it waits on lives here (F2-J4).
                  <Row term="Aceptación">
                    <div className="grid w-full gap-3">
                      <p className="grid gap-0.5">
                        <span className="font-bold">
                          Pendiente de aceptación
                        </span>
                        <span className="max-w-[62ch] text-ink-muted">
                          El cliente abre su enlace en el teléfono, confirma con
                          un código que le llega a su correo, revisa lo anotado
                          y acepta.
                        </span>
                      </p>
                      {linkActions}
                    </div>
                  </Row>
                ) : (
                  <Row term="Aceptación">
                    <span className="numeric">
                      {accepted.pending
                        ? r.erased && !r.voided
                          ? "Quedó sin aceptar: los datos del cliente se borraron."
                          : "El cliente no la aceptó."
                        : ended(acceptedLine(accepted))}
                    </span>
                  </Row>
                )}
              </dl>
              <figure className="grid gap-1.5 border-t-2 border-border-subtle bg-surface-paper px-5 py-4">
                <figcaption className="text-app-label text-ink-muted">
                  {pending
                    ? "El texto que el cliente acepta, versión "
                    : accepted.pending
                      ? "El texto que se le iba a pedir, versión "
                      : "Lo que aceptó, versión "}
                  <span className="numeric">{accepted.version}</span>
                </figcaption>
                <blockquote>{accepted.text}</blockquote>
                {accepted.notice && (
                  <p className="text-app-label text-ink-muted">
                    Aviso de privacidad vigente al aceptar: versión{" "}
                    <span className="numeric">{accepted.notice}</span>
                  </p>
                )}
              </figure>
            </div>
          </Region>
          {links && !pending && (
            // The customer's copy (R10, F2-J), where it sat before F2-J3; only the roles that see contacts.
            <Region className="grid gap-4">
              <Heading>Enlace del cliente</Heading>
              <p className="max-w-[62ch] text-ink-muted">
                {`El cliente abre su comprobante en el teléfono, sin entrar a ${brand.name}, con un código que le llega a su correo: lo anotado, los daños, las fotos y lo que aceptó.`}
              </p>
              {linkActions}
            </Region>
          )}
          {history.length > 0 && (
            <Region className="grid gap-4">
              <Heading count={history.length}>Historial</Heading>
              <ol className={listClass}>
                {history.map((h) => (
                  <li key={h.key} className="grid gap-0.5 px-4 py-3">
                    <span className="numeric font-semibold">{h.what}</span>
                    <span className="numeric text-app-label text-ink-muted">
                      {h.who}, el {momentShown(h.at)}
                    </span>
                  </li>
                ))}
              </ol>
            </Region>
          )}
        </div>
        <div className="grid gap-8 md:gap-10">
          <Region className="grid gap-4">
            <Heading>Lo anotado</Heading>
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
          </Region>
          {r.corrections.length > 0 && (
            <Region className="grid gap-4">
              <Heading count={r.corrections.length}>Correcciones</Heading>
              <ol className={listClass}>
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
                          <dd className="whitespace-pre-line text-ink-muted">
                            {sides.before}
                          </dd>
                          <dt className="text-app-label font-semibold">
                            Después
                          </dt>
                          <dd className="font-semibold whitespace-pre-line">
                            {sides.after}
                          </dd>
                        </dl>
                      )}
                    </li>
                  );
                })}
              </ol>
            </Region>
          )}
        </div>
      </div>
      {r.canVoid && (
        <Region className="grid justify-items-start gap-3 border-t-2 border-border-subtle pt-6">
          <RegionTitle className="font-display text-app-title font-extrabold">
            Anular
          </RegionTitle>
          <p className="max-w-[62ch] text-ink-muted">
            {r.order
              ? `Si se recibió por error, anúlela: su orden ${orderNumber(r.number)} se anula con ella. Conserva su número, que no se usa de nuevo, y lo que se anotó queda para consulta.`
              : "Si se recibió por error, anúlela. Conserva su número, que no se usa de nuevo, y lo que se anotó queda para consulta."}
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
        </Region>
      )}
    </div>
  );
}
