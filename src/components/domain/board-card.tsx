import { ClockIcon } from "lucide-react";
import type { OrderState } from "@/lib/tokens";
import { cn } from "@/lib/utils";
import { OrderStateChip } from "./order-state-chip";
import { PlateBadge } from "./plate-badge";

// A car on the board: plate first, then vehicle, state and time in the shop.
export function BoardCard({
  plate,
  vehicle,
  state,
  time,
  late = false,
  mine = false,
  className,
}: {
  plate: string;
  vehicle: string;
  state: OrderState;
  time: string;
  late?: boolean;
  mine?: boolean;
  className?: string;
}) {
  return (
    <article
      data-late={late || undefined}
      className={cn(
        "grid gap-2 rounded-control border-2 border-border-strong bg-surface-raised p-3 text-ink",
        mine && "bg-accent",
        late && "border-danger bg-danger text-danger-ink",
        className,
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <PlateBadge plate={plate} size="sm" />
        <span
          className={cn(
            "inline-flex items-center gap-1 numeric text-app-label font-semibold",
            !late && "text-ink-muted",
          )}
        >
          <ClockIcon aria-hidden="true" className="size-4" strokeWidth={2.5} />
          {late ? `Atrasado · ${time}` : time}
        </span>
      </div>
      <p className="truncate text-app-body font-semibold">{vehicle}</p>
      <OrderStateChip state={state} size="sm" className="justify-self-start" />
    </article>
  );
}
