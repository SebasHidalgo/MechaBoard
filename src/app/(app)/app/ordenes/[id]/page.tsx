import {
  ArrowUUpLeft,
  Key,
  Prohibit,
  UserSwitch,
} from "@phosphor-icons/react/dist/ssr";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { OrderStateChip } from "@/components/domain/order-state-chip";
import { PlateBadge } from "@/components/domain/plate-badge";
import { KeepsFocus } from "@/components/live/keeps-focus";
import { LiveRefresh } from "@/components/live/live";
import { NotFoundHere } from "@/components/page-answers";
import { ShopShown } from "@/components/session-guard";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { PageHeader } from "@/components/ui/page-header";
import { Region, RegionTitle } from "@/components/ui/region";
import { AnswerToast } from "@/components/ui/toast";
import { crDay, estimateShown, receptionNumber } from "@/lib/acceptance";
import { refusalToast } from "@/lib/answer";
import { atStart, dayLong } from "@/lib/calendar";
import { BOARD_HREF, DELIVERED_HREF } from "@/lib/board";
import { ended, momentShown, RESTRICTED } from "@/lib/corrections";
import { plateShown } from "@/lib/customer-display";
import {
  assignHref,
  deliverHref,
  eventSaid,
  NEXT_STEP,
  ORDER_STATE_LABEL,
  orderHref,
  orderNumber,
  sendBackHref,
} from "@/lib/orders";
import { receptionHref } from "@/lib/reception";
import { carriedAnswer } from "@/server/actions/carry";
import { newFormToken } from "@/server/actions/once";
import { requireShopSession } from "@/server/auth/session";
import { type Order, orderById } from "@/server/modules/orders/orders";
import { asksWho, asksWhy, orderMove } from "@/shared/order-moves";
import { liveSince, topics } from "@/shared/live";
import { roleName } from "@/shared/roles";
import { Heading, PhoneActions, Row } from "../../clientes/parts";
import { ownerName } from "../../recibir/parts";
import { MoveForm } from "../MoveForm";
import { Path } from "../Path";

export const metadata: Metadata = {
  title: "Orden",
  robots: { index: false },
};
export const instant = false;

const GONE = "Alguien que ya no está";
const ERASED = "Se borró con los datos del cliente.";
const link =
  "inline-flex min-h-tap items-center justify-self-start font-bold underline underline-offset-4 focus-visible:outline-3 focus-visible:outline-focus";

// A work order (docs/f3.md, F3-A): what comes next, its facts, its path and its history, for every member; each move only for whoever makes it (R4), contacts only for the roles that see them (R12).
export default async function Page({
  params,
  searchParams,
}: PageProps<"/app/ordenes/[id]">) {
  await connection();
  const read = liveSince();
  const { ctx } = await requireShopSession();
  const { id } = await params;
  const o = await orderById(ctx, id);
  if (!o) return <NotFoundHere />;
  const now = new Date();
  // A move refused before the scripts lands here (docs/forms.md).
  const refused = refusalToast(await carriedAnswer(await searchParams));
  return (
    <div className="grid gap-8 md:gap-10">
      <ShopShown shopId={ctx.shopId} />
      {refused && <AnswerToast {...refused} id="orden" />}
      {/* Its own moves come as its reception's; its vehicle's line and its customer's erasure too. */}
      <LiveRefresh
        topic={topics.customers(ctx.shopId)}
        since={read}
        ids={[o.reception.id, o.vehicle.id, o.owner.id]}
      />
      <PageHeader
        back={{
          href: o.state === "entregado" ? DELIVERED_HREF : BOARD_HREF,
          label: o.state === "entregado" ? "Entregadas" : "La pizarra",
        }}
        title={
          <span className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <span className="numeric">Orden {orderNumber(o.number)}</span>{" "}
            {o.voided ? (
              <Badge tone="error" tail={false} icon={Prohibit}>
                Anulada
              </Badge>
            ) : (
              <OrderStateChip state={o.state} />
            )}
          </span>
        }
        lead={o.vehicle.line}
        aside={
          <PlateBadge plate={plateShown(o.vehicle.plate, o.vehicle.noPlate)} />
        }
      />
      {o.voided && (
        <Notice tone="danger" title="Queda solo para consulta">
          <span className="grid gap-1">
            <span className="numeric">
              {ended(
                `Se anuló con su recepción: la anuló ${o.voided.by ?? GONE.toLowerCase()} el ${momentShown(o.voided.at)}`,
              )}
            </span>
            {o.voided.reason && (
              <span className="whitespace-pre-line">
                Motivo: {o.voided.reason}
              </span>
            )}
          </span>
        </Notice>
      )}
      {o.keptUntil && (
        <Notice title="Respaldo de esta orden">
          <span className="numeric">
            {`Los datos del cliente se borraron. Lo que reportó, quién se llevó el vehículo y los motivos se guardan como respaldo hasta el ${dayLong(crDay(o.keptUntil))}, y solo los ven el ${roleName("owner")} y ${roleName("admin")}.`}
          </span>
        </Notice>
      )}
      <KeepsFocus>
        {!o.voided && <Next o={o} shopId={ctx.shopId} me={ctx.profileId} />}
      </KeepsFocus>
      {/* The gaps draw the hairlines, whatever wraps. */}
      <dl className="grid gap-0.5 overflow-hidden rounded-panel border-2 border-border-strong bg-border-subtle sm:grid-cols-2 lg:grid-cols-4">
        <Row term="Fecha estimada" className="bg-surface-raised">
          <span className="numeric font-bold">
            {o.promisedAt
              ? atStart(estimateShown(o.promisedAt, now))
              : o.voided || o.erased || o.state === "entregado"
                ? "Quedó sin fecha estimada."
                : "Sin fecha todavía"}
          </span>
        </Row>
        <Row term="A cargo" className="bg-surface-raised">
          <span className="font-bold wrap-anywhere">
            {o.mechanic
              ? `${o.mechanic}${o.inCharge ? " (usted)" : ""}`
              : o.voided || o.state === "entregado"
                ? "Sin mecánico"
                : "Sin asignar"}
          </span>
          {o.assigns && (
            <Link href={assignHref(o.id)} className={`${link} -my-1.5 gap-2`}>
              <UserSwitch
                aria-hidden="true"
                weight="bold"
                className="size-5 shrink-0"
              />
              {o.mechanicId ? "Cambiar mecánico" : "Asignar"}
            </Link>
          )}
        </Row>
        <Row term="Cliente" className="bg-surface-raised">
          {o.owner.name ? (
            <Link
              href={`/app/clientes/${o.owner.id}`}
              className={`${link} -my-2.5 wrap-anywhere`}
            >
              {o.owner.name}
            </Link>
          ) : (
            <span className="font-bold">{ownerName(o.owner)}</span>
          )}
          {o.owner.phone && (
            <PhoneActions phone={o.owner.phone} whatsapp={o.owner.whatsapp} />
          )}
        </Row>
        <Row term="Recepción" className="bg-surface-raised">
          <Link
            href={receptionHref(o.reception.id)}
            className={`${link} -my-2.5 numeric`}
          >
            {receptionNumber(o.number)}
          </Link>
          <span className="numeric text-app-label text-ink-muted">
            {ended(`Recibida el ${momentShown(o.reception.receivedAt)}`)}
          </span>
        </Row>
      </dl>
      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-10">
        <Region className="grid min-w-0 gap-4">
          <Heading>Lo que reportó el cliente</Heading>
          <p className="bubble-tail rounded-panel border-2 border-border-strong bg-surface-paper px-4 py-3.5 text-app-field wrap-anywhere whitespace-pre-line">
            {o.reported ??
              (o.restricted ? RESTRICTED : o.erased ? ERASED : "Nada anotado")}
          </p>
        </Region>
        <Region className="grid gap-4 lg:row-span-2">
          <Heading>Recorrido</Heading>
          <Path state={o.state} visits={o.path} stopped={!!o.voided} />
        </Region>
        <History o={o} />
      </div>
    </div>
  );
}

// «Qué sigue»: what the order waits for, the one step that ends it, and the rest, which never competes with it.
function Next({ o, shopId, me }: { o: Order; shopId: string; me: string }) {
  const open = o.state === "entregado" ? null : NEXT_STEP[o.state];
  const main = open && o.moves.find((m) => isMain(m.move));
  const back = o.moves.find((m) => m.move === "back");
  const early = o.moves.some((m) => m.move === "early");
  const reopen = o.moves.find((m) => m.move === "reopen");
  const given = o.history.find((e) => e.action === "delivered");
  const form = {
    shopId,
    orderId: o.id,
    revision: o.revision,
  };
  return (
    <Region className="grid gap-5 rounded-panel border-2 border-border-strong bg-surface-raised p-4 sm:p-6">
      <div className="grid gap-1">
        <RegionTitle className="text-app-label font-bold text-ink-muted">
          Qué sigue
        </RegionTitle>
        <p className="font-display text-app-title font-extrabold">
          {open
            ? o.erased
              ? "Esta orden ya no cambia"
              : open.waits
            : given?.deliveredTo
              ? `Se lo llevó ${given.deliveredTo}`
              : "El vehículo ya se entregó"}
        </p>
        <p className="numeric text-ink-muted">
          {ended(
            open
              ? `En «${ORDER_STATE_LABEL[o.state]}» desde el ${momentShown(o.since)}`
              : `El ${momentShown(o.since)}`,
          )}
        </p>
      </div>
      {open && o.pending && (
        <Notice
          tone="warning"
          title="El cliente todavía no acepta la recepción"
        >
          Falta que toque «Acepto» en su enlace. Mientras tanto se puede ir
          revisando el vehículo.
        </Notice>
      )}
      {main && (
        <div className="grid sm:flex">
          {asksWho(main.move) ? (
            <Link
              href={deliverHref(o.id)}
              className={buttonVariants({
                size: "lg",
                className: "w-full sm:w-auto",
              })}
            >
              <Key aria-hidden="true" weight="bold" />
              {open.label}
            </Link>
          ) : (
            // Another step is another button: a press kept down, or the key pressed again, never takes it too; the focus goes to the region's title.
            <MoveForm
              key={o.revision}
              {...form}
              to={main.to}
              formToken={newFormToken()}
              label={open.label}
              pendingLabel={open.pending}
            />
          )}
        </div>
      )}
      {open && o.takes && (
        <div className="grid justify-items-start gap-2">
          <MoveForm
            key={o.revision}
            {...form}
            mechanic={me}
            formToken={newFormToken()}
            label="Tomar esta orden"
            pendingLabel="Tomando…"
          />
          <p className="max-w-[62ch] text-ink-muted">
            No la tiene nadie. Al tomarla queda a su cargo, y usted la mueve.
          </p>
        </div>
      )}
      {open && o.erased && (
        <p className="max-w-[62ch] text-ink-muted">
          Los datos de su cliente se borraron con el vehículo en el taller.
        </p>
      )}
      {open && !main && !o.takes && !o.erased && (
        // Said instead of a button that would be refused (R4, R12).
        <p className="max-w-[62ch] text-ink-muted">
          {o.state === "aprobacion" || o.state === "listo"
            ? `Ese paso lo dan ${roleName("reception")}, ${roleName("admin")} o el ${roleName("owner")}, que hablan con el cliente.`
            : `Esta orden la tiene ${o.mechanic ?? "otra persona"}. Ese paso lo da quien la tiene, o ${roleName("reception")}, ${roleName("admin")} o el ${roleName("owner")}.`}
        </p>
      )}
      {(back || early) && (
        <div className="flex flex-wrap gap-x-6 gap-y-1 border-t-2 border-border-subtle pt-3">
          {back && (
            <Link href={sendBackHref(o.id)} className={`${link} gap-2`}>
              <ArrowUUpLeft
                aria-hidden="true"
                weight="bold"
                className="size-5 shrink-0"
              />
              Devolver a «{ORDER_STATE_LABEL[back.to]}»
            </Link>
          )}
          {early && (
            <Link href={deliverHref(o.id)} className={`${link} gap-2`}>
              <Key
                aria-hidden="true"
                weight="bold"
                className="size-5 shrink-0"
              />
              Entregar sin terminar
            </Link>
          )}
        </div>
      )}
      {reopen && (
        <div className="grid justify-items-start gap-2 border-t-2 border-border-subtle pt-5">
          <MoveForm
            key={o.revision}
            {...form}
            to={reopen.to}
            formToken={newFormToken()}
            variant="outline"
            label="Reabrir la entrega"
            pendingLabel="Reabriendo…"
            confirm={{
              title: "¿Reabrir la entrega?",
              description: `La orden vuelve a «${ORDER_STATE_LABEL[reopen.to]}», donde estaba. En el historial queda que se entregó y que usted la reabrió.`,
              confirmLabel: "Sí, reabrir",
            }}
          />
          <p className="text-app-label text-ink-muted">
            Si se entregó por error. Solo se puede hoy.
          </p>
        </div>
      )}
      {o.reopenClosed && o.reopenClosed !== "plazo" && (
        <p className="border-t-2 border-border-subtle pt-4 text-ink-muted">
          El vehículo ya volvió al taller: está en la orden{" "}
          <Link
            href={orderHref(o.reopenClosed.order.id)}
            className="numeric font-bold text-ink underline underline-offset-4"
          >
            {orderNumber(o.reopenClosed.order.number)}
          </Link>
          .
        </p>
      )}
    </Region>
  );
}
const isMain = (m: Order["moves"][number]["move"]) =>
  m === "advance" || m === "approve" || m === "deliver";

// Every event in a sentence, newest first, with who and when.
function History({ o }: { o: Order }) {
  const gone = o.restricted ? RESTRICTED : ERASED;
  return (
    <Region className="grid min-w-0 gap-4">
      <Heading count={o.history.length}>Historial</Heading>
      <ol className="divide-y-2 divide-border-subtle overflow-hidden rounded-control border-2 border-border-strong bg-surface-raised">
        {o.history.map((e) => {
          const move = e.from && e.to ? orderMove(e.from, e.to, e.to) : null;
          // An erased customer's: what was asked is no longer shown, or only to those who may (R27).
          const hidden =
            o.erased &&
            move !== null &&
            ((asksWho(move) && !e.deliveredTo) || (asksWhy(move) && !e.reason));
          return (
            <li key={e.id} className="grid gap-0.5 px-4 py-3">
              <span className="font-semibold wrap-anywhere">
                {eventSaid(e)}
              </span>
              {e.reason && (
                <span className="wrap-anywhere whitespace-pre-line">
                  Motivo: {e.reason}
                </span>
              )}
              {hidden && <span className="text-app-label">{gone}</span>}
              <time
                dateTime={e.at.toISOString()}
                className="numeric text-app-label text-ink-muted"
              >
                {atStart(`el ${momentShown(e.at)}`)}
              </time>
            </li>
          );
        })}
      </ol>
    </Region>
  );
}
