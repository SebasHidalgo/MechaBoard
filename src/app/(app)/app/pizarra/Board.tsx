import {
  CarProfile,
  Kanban,
  MagnifyingGlass,
  UserCircleDashed,
} from "@phosphor-icons/react/dist/ssr";
import type { Icon } from "@phosphor-icons/react";
import Link from "next/link";
import { BoardCard } from "@/components/domain/board-card";
import { ORDER_STATE_META } from "@/components/domain/order-state-chip";
import { LiveRefresh, LiveRows } from "@/components/live/live";
import { buttonVariants } from "@/components/ui/button";
import {
  BOARD_HREF,
  BOARD_STATES,
  type BoardAsk,
  boardHref,
  dueShown,
  filterParams,
} from "@/lib/board";
import { plateShown } from "@/lib/customer-display";
import { orderHref, ordersShown } from "@/lib/orders";
import type { OrderState } from "@/lib/tokens";
import { cn } from "@/lib/utils";
import { Region, RegionList, RegionTitle } from "@/components/ui/region";
import type { boardOrders } from "@/server/modules/orders/board";
import { topics } from "@/shared/live";
import { CustomerSearch } from "../clientes/CustomerSearch";
import { BoardClock, BoardIds, Column, ToColumn, Waited } from "./live";
import { MechanicFilter } from "./MechanicFilter";

// The board (docs/f3.md, R9 to R12): five columns by width, one list by state on a phone; the filters are the address's, so it works before the scripts.

// Short names, so the five fit a phone's tiles.
const SHORT: Partial<Record<OrderState, string>> = {
  aprobacion: "Aprobación",
  reparacion: "Reparación",
};
const ring =
  "focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus";
const tile =
  "grid min-h-tap-lg content-center gap-0.5 rounded-control border-2 px-2.5 py-1.5";
const link = `inline-flex min-h-tap items-center font-bold text-ink underline underline-offset-4 hover:no-underline ${ring}`;

// How many that nobody has show under an empty «Mías».
const AT_HAND = 6;

type Shown = Awaited<ReturnType<typeof boardOrders>>;

export function Board({
  shopId,
  since,
  now,
  ask,
  board,
  receives,
  mine,
}: {
  shopId: string;
  since: number;
  now: Date;
  ask: BoardAsk;
  board: Shown;
  // Who receives vehicles has the empty board's one action.
  receives: boolean;
  // The reader, when their board opens on «Mías» (R12).
  mine: string | null;
}) {
  const { query, only } = ask;
  const all = boardHref({ query: "", only: null }, mine);
  const filtered = !!query || !!only;
  const shown = board.orders.length;
  const in_ = (state: OrderState) =>
    board.orders.filter((o) => o.state === state);
  return (
    <BoardClock
      at={boardHref(ask, mine)}
      topic={topics.customers(shopId)}
      now={now.getTime()}
      turn={board.turn.getTime()}
    >
      {/* A move, a vehicle received, voided or delivered, its date; a customer's name only while it is searched (docs/realtime.md). */}
      <LiveRefresh
        topic={topics.customers(shopId)}
        since={since}
        kinds={query ? undefined : ["reception", "vehicle"]}
      />
      <section aria-label="Pizarra" className="grid gap-5">
        {board.total === 0 ? (
          <Empty
            icon={Kanban}
            title="No hay vehículos en el taller"
            action={
              receives && (
                <Link
                  href="/app/recibir"
                  className={buttonVariants({
                    size: "lg",
                    className: "mt-2 w-full sm:w-auto",
                  })}
                >
                  <CarProfile aria-hidden="true" weight="bold" />
                  Recibir un vehículo
                </Link>
              )
            }
          >
            Cada vehículo que se recibe aparece aquí solo, y sale cuando se
            entrega.
          </Empty>
        ) : (
          <BoardIds>
            <Filters ask={ask} board={board} mine={mine} />
            <nav aria-label="Ir a un estado" className="md:hidden">
              <ul className="grid grid-cols-3 gap-2">
                {BOARD_STATES.map((state) => {
                  const { icon: Icon, label } = ORDER_STATE_META[state];
                  const words = (
                    <>
                      <span className="flex items-center justify-between">
                        <span className="font-display numeric text-app-title leading-none font-extrabold">
                          {in_(state).length}
                        </span>
                        <Icon
                          aria-hidden="true"
                          weight="bold"
                          className="size-4.5"
                        />
                      </span>
                      <span className="text-app-meta font-bold">
                        {SHORT[state] ?? label}
                      </span>
                    </>
                  );
                  return (
                    <li key={state}>
                      {/* Nothing found has no columns to go to. */}
                      {shown ? (
                        <ToColumn
                          state={state}
                          className={cn(
                            tile,
                            ring,
                            "border-border-strong bg-surface-raised active:bg-surface-sunken",
                          )}
                        >
                          {words}
                        </ToColumn>
                      ) : (
                        <span
                          className={cn(
                            tile,
                            "border-border-subtle text-ink-muted",
                          )}
                        >
                          {words}
                        </span>
                      )}
                    </li>
                  );
                })}
                <li>
                  <LateTile ask={ask} late={board.late} mine={mine} />
                </li>
              </ul>
            </nav>
            {/* Heard as it changes, whatever the filter finds. */}
            <div aria-live="polite" className="empty:hidden">
              {filtered && (
                <p className="flex flex-wrap items-center gap-x-3 text-ink-muted">
                  <span className="numeric">
                    {shown === 1 ? "Se ve" : "Se ven"} {shown} de{" "}
                    {ordersShown(board.total)}.
                  </span>
                  <Link href={all} className={link}>
                    Ver todas
                  </Link>
                </p>
              )}
            </div>
            {shown === 0 ? (
              <>
                <Nothing ask={ask} board={board} mine={mine} />
                {!query && mine && ask.mechanic === mine && (
                  <AtHand free={board.free} now={now} mine={mine} />
                )}
              </>
            ) : (
              // Mounted with the board: a card that arrives, or changes column, is marked.
              <LiveRows>
                <ol
                  aria-label="Columnas de la pizarra"
                  className="grid gap-7 md:grid-cols-2 md:gap-0.5 md:overflow-hidden md:rounded-panel md:border-2 md:border-border-strong md:bg-border-subtle lg:grid-cols-3 xl:grid-cols-5"
                >
                  {BOARD_STATES.map((state) => {
                    const { icon: Icon, label } = ORDER_STATE_META[state];
                    const here = in_(state);
                    return (
                      <Column
                        key={state}
                        state={state}
                        className="grid min-w-0 content-start gap-3 md:bg-surface-paper md:p-3"
                      >
                        <h2 className="flex items-center gap-2 border-b-2 border-border-strong pb-2 font-display text-app-heading font-extrabold outline-none md:min-h-12 md:border-b-0 md:pb-0">
                          <Icon
                            aria-hidden="true"
                            weight="bold"
                            className="size-5 shrink-0"
                          />
                          <span className="min-w-0">{label}</span>{" "}
                          <span className="ml-auto grid h-7 min-w-7 shrink-0 place-items-center rounded-pill border-2 border-border-strong bg-surface-raised px-2 font-sans numeric text-app-label font-bold">
                            {here.length}
                          </span>
                        </h2>
                        {here.length ? (
                          <ul className="grid gap-3">
                            {here.map((o) => (
                              <li
                                key={o.id}
                                data-order={o.id}
                                data-live-key={`${o.id} ${state}`}
                                className="min-w-0 rounded-[1.125rem]"
                              >
                                <OrderCard o={o} now={now} />
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <p className="text-app-label text-ink-muted">
                            {filtered
                              ? "Ninguna con ese filtro."
                              : "Ninguna por ahora."}
                          </p>
                        )}
                      </Column>
                    );
                  })}
                  {/* Five columns leave the last place of two or three across. */}
                  <li
                    aria-hidden="true"
                    className="hidden bg-surface-paper md:block xl:hidden"
                  />
                </ol>
              </LiveRows>
            )}
          </BoardIds>
        )}
      </section>
    </BoardClock>
  );
}

function OrderCard({
  o,
  now,
  alone = false,
}: {
  o: Shown["orders"][number];
  now: Date;
  // Out of its column: the card says its state.
  alone?: boolean;
}) {
  return (
    <BoardCard
      href={orderHref(o.id)}
      plate={plateShown(o.vehicle.plate, o.vehicle.noPlate)}
      vehicle={o.vehicle.line}
      reported={o.reported}
      waited={<Waited since={o.since.getTime()} />}
      due={dueShown(o, now)}
      mechanic={o.mechanic}
      state={alone ? o.state : undefined}
      late={o.late}
      pending={o.pending}
    />
  );
}

/** What a filter that finds nothing says; a search inside one offers the whole board. */
function Nothing({
  ask: { query, only, mechanic },
  board,
  mine,
}: {
  ask: BoardAsk;
  board: Shown;
  mine: string | null;
}) {
  const name = board.mechanics.find((m) => m.id === mechanic)?.name;
  const own = mechanic !== undefined && mechanic === mine;
  const of = {
    atrasadas: " atrasada",
    "sin-asignar": " sin asignar",
    mecanico: own ? " suya" : ` a cargo de ${name ?? "esa persona"}`,
  };
  if (query)
    return (
      <Empty
        icon={MagnifyingGlass}
        title={`Ninguna orden${only ? of[only] : ""} con «${query}»`}
        action={
          only && (
            <Link
              href={boardHref({ query, only: null }, mine)}
              className={buttonVariants({ variant: "outline" })}
            >
              Buscar en todas
            </Link>
          )
        }
      >
        Revise la placa o el nombre del cliente. Los vehículos ya entregados no
        están en la pizarra.
      </Empty>
    );
  if (only === "sin-asignar")
    return (
      <Empty icon={UserCircleDashed} title="Ninguna orden sin asignar">
        Todas tienen a alguien a cargo.
      </Empty>
    );
  if (only === "mecanico")
    return (
      <Empty
        icon={Kanban}
        title={
          own
            ? "Usted no tiene órdenes a cargo"
            : `${name ?? "Esa persona"} no tiene órdenes a cargo`
        }
      >
        {!own
          ? name
            ? "Cuando tenga una, aparece aquí sola."
            : "Puede que ya no esté en el taller."
          : board.free.length
            ? "Cuando le asignen una, aparece aquí sola. También puede tomar una de las que nadie tiene."
            : "Cuando le asignen una, aparece aquí sola. Por ahora todas las del taller tienen a alguien a cargo."}
      </Empty>
    );
  return (
    <Empty icon={MagnifyingGlass} title="Ninguna orden atrasada">
      Ninguna ha pasado su fecha estimada.
    </Empty>
  );
}

// Under an empty «Mías», the ones nobody has, the soonest due first (R12).
function AtHand({
  free,
  now,
  mine,
}: {
  free: Shown["free"];
  now: Date;
  mine: string;
}) {
  if (!free.length) return null;
  return (
    <LiveRows>
      <Region className="grid gap-3">
        <RegionTitle className="font-display text-app-heading font-extrabold">
          Sin asignar
        </RegionTitle>
        <RegionList className="grid items-start gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {free.slice(0, AT_HAND).map((o) => (
            <li
              key={o.id}
              data-order={o.id}
              data-live-key={o.id}
              className="min-w-0 rounded-[1.125rem]"
            >
              <OrderCard o={o} now={now} alone />
            </li>
          ))}
        </RegionList>
        {free.length > AT_HAND && (
          <Link
            href={boardHref({ query: "", only: "sin-asignar" }, mine)}
            className={`${link} justify-self-start`}
          >
            Ver las {free.length} sin asignar
          </Link>
        )}
      </Region>
    </LiveRows>
  );
}

const CHOSEN = "border-border-strong bg-surface-inverse text-ink-inverse";
const FREE =
  "border-border-field bg-surface-raised hover:border-border-strong active:bg-surface-sunken";

// The search, then the filters, one at a time; on a phone, the late ones are the tiles' sixth.
function Filters({
  ask,
  board: { total, late, free, mechanics },
  mine,
}: {
  ask: BoardAsk;
  board: Shown;
  mine: string | null;
}) {
  const { query } = ask;
  const choices: [ask: BoardAsk, label: string, count: number, at?: string][] =
    [
      [{ query, only: null }, "Todas", total],
      [{ query, only: "atrasadas" }, "Atrasadas", late, "max-md:hidden"],
      [{ query, only: "sin-asignar" }, "Sin asignar", free.length],
    ];
  if (mine)
    choices.unshift([
      { query, only: "mecanico", mechanic: mine },
      "Mías",
      mechanics.find((m) => m.id === mine)?.open ?? 0,
    ]);
  return (
    <div className="flex flex-wrap items-end gap-x-6 gap-y-4">
      <div className="w-full md:max-w-md">
        <CustomerSearch
          query={query}
          keep={filterParams(ask, mine)}
          path={BOARD_HREF}
          name="Pizarra"
          label="Buscar por placa o cliente"
          placeholder="Ej.: ABC-123 o Mora"
          hint=""
        />
      </div>
      <div className="flex min-w-0 flex-wrap gap-2">
        <ul aria-label="Mostrar" className="flex flex-wrap gap-2">
          {choices.map(([to, label, count, at]) => {
            const on = to.only === ask.only && to.mechanic === ask.mechanic;
            return (
              <li key={label} className={at}>
                <Link
                  href={boardHref(to, mine)}
                  scroll={false}
                  aria-current={on ? "true" : undefined}
                  className={cn(
                    "inline-flex min-h-tap items-center gap-2 rounded-pill border-2 px-3.5 text-app-label font-bold transition-colors duration-(--duration-fast) ease-standard select-none",
                    ring,
                    on ? CHOSEN : FREE,
                  )}
                >
                  {label} <span className="numeric">{count}</span>
                </Link>
              </li>
            );
          })}
        </ul>
        {mechanics.length > 0 && (
          <MechanicFilter
            query={query}
            mechanic={ask.mechanic}
            mine={mine}
            mechanics={mechanics}
          />
        )}
      </div>
    </div>
  );
}

function LateTile({
  ask,
  late,
  mine,
}: {
  ask: BoardAsk;
  late: number;
  mine: string | null;
}) {
  const on = ask.only === "atrasadas";
  return (
    <Link
      href={boardHref(
        { query: ask.query, only: on ? null : "atrasadas" },
        mine,
      )}
      scroll={false}
      aria-current={on ? "true" : undefined}
      className={cn(tile, ring, "border-dashed", on ? CHOSEN : FREE)}
    >
      <span className="font-display numeric text-app-title leading-none font-extrabold">
        {late}
      </span>
      <span className="text-app-meta font-bold">
        {late === 1 ? "Atrasada" : "Atrasadas"}
      </span>
    </Link>
  );
}

function Empty({
  icon: Glyph,
  title,
  action,
  children,
}: {
  icon: Icon;
  title: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="grid justify-items-center gap-3 rounded-panel border-2 border-border-strong bg-surface-raised px-6 py-12 text-center sm:py-16">
      <span
        aria-hidden="true"
        className="grid size-14 place-items-center rounded-pill border-2 border-dashed border-border-field bg-surface-paper"
      >
        <Glyph weight="bold" className="size-7 text-ink-muted" />
      </span>
      <p className="font-display text-app-title font-extrabold text-balance">
        {title}
      </p>
      <p className="max-w-[48ch] text-ink-muted">{children}</p>
      {action}
    </div>
  );
}
