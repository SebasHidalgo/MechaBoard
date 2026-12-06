import { Clock } from "@phosphor-icons/react/dist/ssr";
import { Badge } from "@/components/ui/badge";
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
        "grid gap-2 rounded-[1.125rem] border-2 border-border-strong bg-surface-raised px-3.5 pt-3 pb-4 text-ink",
        mine && "shadow-[4px_5px_0_var(--color-accent)]",
        className,
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <PlateBadge plate={plate} size="sm" />
        <span className="inline-flex items-center gap-1 numeric text-app-label font-bold text-ink-muted">
          <Clock aria-hidden="true" weight="bold" className="size-4" />
          {time}
        </span>
      </div>
      <p className="truncate text-app-field font-bold">{vehicle}</p>
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-3 pt-1">
        <OrderStateChip state={state} size="sm" />
        {late && (
          <Badge tone="late" icon={Clock} size="sm">
            Atrasado
          </Badge>
        )}
      </div>
    </article>
  );
}
