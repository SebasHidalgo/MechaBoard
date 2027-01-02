import { ORDER_STATE_META } from "@/components/domain/order-state-chip";
import { momentShown } from "@/lib/corrections";
import { ORDER_STATES, type OrderState } from "@/lib/tokens";
import { cn } from "@/lib/utils";

/** The order's way through the shop: each state it has been in and when, the one it is in now, and what is left (docs/f3.md). */
export function Path({
  state,
  visits,
  stopped,
}: {
  state: OrderState;
  visits: { state: OrderState; at: Date }[];
  // Voided: nothing is left to come.
  stopped: boolean;
}) {
  const here = ORDER_STATES.indexOf(state);
  const atOf = new Map(visits.map((v) => [v.state, v.at]));
  const shown = ORDER_STATES.filter(
    (s, i) => !stopped || i <= here || atOf.has(s),
  );
  return (
    <ol className="grid">
      {shown.map((s) => {
        const i = ORDER_STATES.indexOf(s);
        const { icon: Icon, label } = ORDER_STATE_META[s];
        const at = atOf.get(s);
        const now = i === here;
        // Past it and never in it: delivered early. Sent back from it: it was there, and is not now.
        const note = at
          ? i > here
            ? `Estuvo: ${momentShown(at)}`
            : momentShown(at)
          : i < here
            ? "No pasó por aquí"
            : null;
        return (
          <li
            key={s}
            aria-current={now ? "step" : undefined}
            className="grid grid-cols-[2.25rem_minmax(0,1fr)] gap-x-3"
          >
            <span aria-hidden="true" className="grid justify-items-center">
              <span
                className={cn(
                  "grid size-9 place-items-center rounded-pill border-2",
                  now
                    ? "border-border-strong bg-accent text-accent-ink"
                    : at && i < here
                      ? "border-border-strong bg-surface-inverse text-ink-inverse"
                      : "border-dashed border-border-field bg-surface-paper text-ink-muted",
                )}
              >
                <Icon weight="bold" className="size-4.5" />
              </span>
              {s !== shown.at(-1) && (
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
                className={cn(
                  now
                    ? "font-bold"
                    : at && i < here
                      ? "font-semibold"
                      : "text-ink-muted",
                )}
              >
                {label}
                {now && !stopped && <span className="sr-only"> (ahora)</span>}
              </span>
              {note && (
                <span className="numeric text-app-label text-ink-muted">
                  {note}
                </span>
              )}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
