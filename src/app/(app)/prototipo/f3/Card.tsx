import {
  CalendarBlank,
  HandPalm,
  Hourglass,
  User,
  Warning,
  Wrench,
} from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";
import { PlateBadge } from "@/components/domain/plate-badge";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import {
  firstName,
  isLate,
  type Order,
  PAUSES,
  since,
  span,
  when,
} from "./data";

export function Marks({ o, size }: { o: Order; size?: "sm" | "md" }) {
  const marks = [
    isLate(o) && (
      <Badge key="late" tone="late" icon={Warning} size={size} tail={false}>
        Atrasado
      </Badge>
    ),
    o.pause && (
      <Badge key="pause" tone="wait" icon={HandPalm} size={size} tail={false}>
        {o.pause.reason === "repuesto" ? "Falta repuesto" : "Detenida"}
      </Badge>
    ),
    o.unaccepted && (
      <Badge key="open" tone="wait" icon={Hourglass} size={size} tail={false}>
        Sin aceptar
      </Badge>
    ),
    o.unrepaired && (
      <Badge key="no" tone="plain" icon={Wrench} size={size} tail={false}>
        Sin reparar
      </Badge>
    ),
  ].filter(Boolean);
  return marks.length ? (
    <div className="flex flex-wrap gap-1.5">{marks}</div>
  ) : null;
}

// A vehicle on the board (R11): the whole card opens its order; the customer's name is inside it, never here.
export function Card({
  o,
  href,
  mine,
}: {
  o: Order;
  href: string | null;
  mine: boolean;
}) {
  const body = (
    <>
      <span className="flex items-center justify-between gap-2">
        <PlateBadge plate={o.plate} size="sm" />
        <span className="numeric text-app-label font-bold text-ink-muted">
          {span(since(o))}
        </span>
      </span>
      <span className="grid gap-0.5">
        <span className="text-app-field leading-tight font-bold">
          {o.vehicle}
        </span>
        <span className="line-clamp-1 text-app-label text-ink-muted">
          {o.reported}
        </span>
      </span>
      <Marks o={o} size="sm" />
      <span className="grid gap-1 border-t-2 border-border-subtle pt-2 text-app-label">
        <span className="flex items-center gap-1.5">
          <User aria-hidden="true" weight="bold" className="size-4 shrink-0" />
          {o.mechanic ? (
            <span className="font-bold">{firstName(o.mechanic)}</span>
          ) : (
            <span className="text-ink-muted">Sin asignar</span>
          )}
        </span>
        <span className="flex items-center gap-1.5">
          <CalendarBlank
            aria-hidden="true"
            weight="bold"
            className="size-4 shrink-0"
          />
          {o.state === "listo" ? (
            <span className="numeric">Lista desde {when(since(o))}</span>
          ) : o.promised ? (
            <span className={cn("numeric", isLate(o) && "font-bold")}>
              {isLate(o) ? "Era para" : "Para"} {when(o.promised)}
            </span>
          ) : (
            <span className="text-ink-muted">Sin fecha todavía</span>
          )}
        </span>
      </span>
      {o.pause && <span className="sr-only">{PAUSES[o.pause.reason]}</span>}
    </>
  );
  const look = cn(
    "grid gap-2.5 rounded-[1.125rem] border-2 border-border-strong bg-surface-raised px-3.5 py-3 text-ink",
    mine && "shadow-[4px_5px_0_var(--color-accent)]",
  );
  return href ? (
    <Link
      href={href}
      className={cn(
        look,
        "transition-colors duration-(--duration-fast) ease-standard hover:bg-surface-paper focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus active:bg-surface-sunken",
      )}
    >
      {body}
    </Link>
  ) : (
    <div className={look}>{body}</div>
  );
}
