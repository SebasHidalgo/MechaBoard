import { ORDER_STATE_META } from "@/components/domain/order-state-chip";
import { ORDER_STATES } from "@/lib/tokens";
import { cn } from "@/lib/utils";
import { type Order, span, upper, when } from "./data";

// The order's road through the shop, each stop with when it got there and how long it took (R22).
export function Path({ o }: { o: Order }) {
  const here = ORDER_STATES.indexOf(o.state);
  return (
    <ol className="grid">
      {ORDER_STATES.map((s, i) => {
        const Icon = ORDER_STATE_META[s].icon;
        const at = i <= here ? o.path[s] : undefined;
        const next = ORDER_STATES.slice(i + 1, here + 1)
          .map((x) => o.path[x])
          .find(Boolean);
        const last = i === ORDER_STATES.length - 1;
        return (
          <li
            key={s}
            aria-current={i === here ? "step" : undefined}
            className="grid grid-cols-[2.25rem_1fr] gap-x-3"
          >
            <span aria-hidden="true" className="grid justify-items-center">
              <span
                className={cn(
                  "grid size-9 place-items-center rounded-pill border-2",
                  i === here
                    ? "border-border-strong bg-accent text-accent-ink"
                    : at
                      ? "border-border-strong bg-surface-inverse text-ink-inverse"
                      : "border-dashed border-border-field bg-surface-paper text-ink-muted",
                )}
              >
                <Icon weight="bold" className="size-4.5" />
              </span>
              {!last && (
                <span
                  className={cn(
                    "min-h-5 w-0.5 flex-1",
                    i < here ? "bg-border-strong" : "bg-border-subtle",
                  )}
                />
              )}
            </span>
            <span className="grid content-start gap-0.5 pt-1.5 pb-4">
              <span
                className={cn("font-bold", !at && "font-normal text-ink-muted")}
              >
                {ORDER_STATE_META[s].label}
              </span>
              <span className="numeric text-app-label text-ink-muted">
                {at
                  ? `${upper(when(at))}${s === "entregado" ? "" : ` · ${span(at, next)}`}`
                  : i < here
                    ? "No hizo falta"
                    : null}
              </span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}
