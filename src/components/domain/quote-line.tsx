import { Check, Minus } from "@phosphor-icons/react/dist/ssr";
import { cn } from "@/lib/utils";
import { Money } from "./money";

type Urgency = "urgente" | "pronto" | "puede-esperar";
type Decision = "pendiente" | "aprobado" | "rechazado";

const URGENCY: Record<Urgency, { label: string; className: string }> = {
  urgente: {
    label: "Urgente",
    className: "border-danger bg-danger-soft text-danger",
  },
  pronto: {
    label: "Pronto",
    className: "border-warning bg-warning-soft text-ink",
  },
  "puede-esperar": {
    label: "Puede esperar",
    className: "border-border-field bg-surface-paper text-ink-muted",
  },
};

// One line of a quote: what, how urgent, how much, and the customer's answer.
export function QuoteLine({
  label,
  centimos,
  urgency,
  decision = "pendiente",
  className,
}: {
  label: string;
  centimos: number;
  urgency: Urgency;
  decision?: Decision;
  className?: string;
}) {
  const u = URGENCY[urgency];
  const off = decision === "rechazado";
  return (
    <li
      data-decision={decision}
      className={cn(
        "grid min-h-tap grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 border-b border-border-subtle py-2 text-app-body",
        off && "text-ink-muted",
        className,
      )}
    >
      <span className={cn("min-w-0 truncate", off && "line-through")}>
        {label}
      </span>
      <Money
        centimos={centimos}
        struck={off}
        className="text-right font-semibold"
      />
      <span className="flex items-center gap-2">
        <span
          className={cn(
            "inline-flex min-h-6.5 items-center rounded-pill border-[1.5px] px-2.5 text-app-meta font-bold",
            u.className,
          )}
        >
          {u.label}
        </span>
      </span>
      <span
        className={cn(
          "inline-flex items-center justify-end gap-1 text-app-meta font-extrabold tracking-wide uppercase",
          decision === "aprobado" ? "text-success" : "text-ink-muted",
        )}
      >
        {decision === "aprobado" && (
          <>
            <Check aria-hidden="true" weight="bold" className="size-4" />
            Aprobado
          </>
        )}
        {decision === "rechazado" && (
          <>
            <Minus aria-hidden="true" weight="bold" className="size-4" />
            Después
          </>
        )}
        {decision === "pendiente" && "Por aprobar"}
      </span>
    </li>
  );
}
