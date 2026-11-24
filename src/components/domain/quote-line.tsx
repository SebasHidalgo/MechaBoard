import { CheckIcon, MinusIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { Money } from "./money";

export type Urgency = "urgente" | "pronto" | "puede-esperar";
export type Decision = "pendiente" | "aprobado" | "rechazado";

const URGENCY: Record<Urgency, { label: string; className: string }> = {
  urgente: {
    label: "Urgente",
    className: "border-danger bg-danger text-danger-ink",
  },
  pronto: {
    label: "Pronto",
    className: "border-border-strong bg-warning text-warning-ink",
  },
  "puede-esperar": {
    label: "Puede esperar",
    className: "border-ink-muted bg-surface-raised text-ink-muted",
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
            "inline-flex min-h-6 items-center rounded-chip border-[1.5px] px-1.5 text-app-meta font-bold tracking-wide uppercase",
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
            <CheckIcon aria-hidden="true" className="size-4" strokeWidth={3} />
            Aprobado
          </>
        )}
        {decision === "rechazado" && (
          <>
            <MinusIcon aria-hidden="true" className="size-4" strokeWidth={3} />
            Después
          </>
        )}
        {decision === "pendiente" && "Por aprobar"}
      </span>
    </li>
  );
}
