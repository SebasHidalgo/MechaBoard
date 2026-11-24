import {
  CircleCheckIcon,
  ClipboardListIcon,
  HourglassIcon,
  KeyRoundIcon,
  SearchIcon,
  WrenchIcon,
  type LucideIcon,
} from "lucide-react";
import type { OrderState } from "@/lib/tokens";
import { cn } from "@/lib/utils";

export const ORDER_STATE_META: Record<
  OrderState,
  { label: string; icon: LucideIcon; className: string }
> = {
  recibido: {
    label: "Recibido",
    icon: ClipboardListIcon,
    className: "bg-state-recibido text-state-recibido-ink",
  },
  diagnostico: {
    label: "Diagnóstico",
    icon: SearchIcon,
    className: "bg-state-diagnostico text-state-diagnostico-ink",
  },
  aprobacion: {
    label: "Esperando aprobación",
    icon: HourglassIcon,
    className: "bg-state-aprobacion text-state-aprobacion-ink",
  },
  reparacion: {
    label: "En reparación",
    icon: WrenchIcon,
    // Hazard stripes sit behind a solid label plate; the text never touches them.
    className:
      "hazard pr-0 pl-3 text-state-reparacion-ink *:data-label:self-stretch *:data-label:border-l-2 *:data-label:border-border-strong *:data-label:bg-state-reparacion *:data-label:pr-2.5 *:data-label:pl-1.5",
  },
  listo: {
    label: "Listo",
    icon: CircleCheckIcon,
    className: "bg-state-listo text-state-listo-ink",
  },
  entregado: {
    label: "Entregado",
    icon: KeyRoundIcon,
    className: "bg-state-entregado text-state-entregado-ink",
  },
};

// Square chip, ink frame; colour, icon and word all carry the state.
export function OrderStateChip({
  state,
  size = "md",
  className,
}: {
  state: OrderState;
  size?: "sm" | "md";
  className?: string;
}) {
  const meta = ORDER_STATE_META[state];
  const Icon = meta.icon;
  return (
    <span
      data-state={state}
      className={cn(
        "inline-flex items-center rounded-chip border-2 border-border-strong font-sans font-bold whitespace-nowrap",
        size === "sm"
          ? "min-h-7 px-2 text-app-meta"
          : "min-h-8 px-2.5 text-app-label",
        meta.className,
        className,
      )}
    >
      <span data-label className="inline-flex items-center gap-1.5">
        <Icon
          aria-hidden="true"
          className="size-4 shrink-0"
          strokeWidth={2.5}
        />
        {meta.label}
      </span>
    </span>
  );
}
