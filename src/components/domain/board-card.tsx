import {
  CalendarBlank,
  Clock,
  Hourglass,
  Warning,
} from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { PlateBadge } from "./plate-badge";

/** A vehicle on the board (docs/f3.md, R11): the whole card opens its order; its customer's name is inside it, never here. */
export function BoardCard({
  href,
  plate,
  vehicle,
  reported,
  waited,
  due,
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
      {(late || pending) && (
        <span className="flex flex-wrap gap-1.5">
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
      <span className="flex items-start gap-1.5 border-t-2 border-border-subtle pt-2 text-app-label">
        <CalendarBlank
          aria-hidden="true"
          weight="bold"
          className="mt-0.5 size-4 shrink-0"
        />
        <span className={late ? "numeric font-bold" : "numeric"}>{due}</span>
      </span>
    </Link>
  );
}
