import {
  CalendarBlank,
  Clock,
  Hourglass,
  User,
  Warning,
} from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import type { OrderState } from "@/lib/tokens";
import { cn } from "@/lib/utils";
import { OrderStateChip } from "./order-state-chip";
import { PlateBadge } from "./plate-badge";

/** A vehicle on the board (docs/f3.md, R11): the whole card opens its order; its customer's name is inside it, never here. */
export function BoardCard({
  href,
  plate,
  vehicle,
  reported,
  waited,
  due,
  mechanic,
  state,
  late = false,
  pending = false,
}: {
  href: string;
  plate: string;
  vehicle: string;
  reported: string | null;
  // How long it has been in its state.
  waited: React.ReactNode;
  // Its date in words, or since when a ready one waits (dueShown).
  due: string;
  // Who has it in charge; null, nobody.
  mechanic: string | null;
  // Its state, where no column says it.
  state?: OrderState;
  late?: boolean;
  // Its customer has not accepted the reception yet.
  pending?: boolean;
}) {
  return (
    <Link
      href={href}
      className="grid gap-2.5 rounded-[1.125rem] border-2 border-border-strong bg-surface-raised px-3.5 py-3 text-ink transition-colors duration-(--duration-fast) ease-standard hover:bg-surface-paper focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus active:bg-surface-sunken"
    >
      <span className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5">
        <PlateBadge plate={plate} size="sm" />
        <span className="inline-flex items-center gap-1 numeric text-app-label font-bold whitespace-nowrap text-ink-muted">
          <Clock aria-hidden="true" weight="bold" className="size-4" />
          <span className="sr-only">En este estado hace </span>
          {waited}
        </span>
      </span>
      <span className="grid min-w-0 gap-0.5">
        <span className="text-app-field leading-tight font-bold">
          {vehicle}
        </span>
        {reported && (
          <span className="truncate text-app-label text-ink-muted">
            {reported}
          </span>
        )}
      </span>
      {(state || late || pending) && (
        <span className={cn("flex flex-wrap gap-1.5", state && "pb-1.5")}>
          {state && <OrderStateChip state={state} size="sm" />}
          {late && (
            <Badge tone="late" icon={Warning} size="sm" tail={false}>
              Atrasado
            </Badge>
          )}
          {pending && (
            <Badge tone="wait" icon={Hourglass} size="sm" tail={false}>
              Sin aceptar
            </Badge>
          )}
        </span>
      )}
      <span className="grid gap-1 border-t-2 border-border-subtle pt-2 text-app-label">
        <span className="flex items-start gap-1.5">
          <CalendarBlank
            aria-hidden="true"
            weight="bold"
            className="mt-0.5 size-4 shrink-0"
          />
          <span className={late ? "numeric font-bold" : "numeric"}>{due}</span>
        </span>
        <span className="flex min-w-0 items-center gap-1.5">
          <User aria-hidden="true" weight="bold" className="size-4 shrink-0" />
          {mechanic ? (
            <span className="truncate font-bold">
              <span className="sr-only">A cargo: </span>
              {mechanic}
            </span>
          ) : (
            <span className="text-ink-muted">Sin asignar</span>
          )}
        </span>
      </span>
    </Link>
  );
}
