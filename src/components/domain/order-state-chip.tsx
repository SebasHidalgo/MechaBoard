import {
  Checks,
  ClipboardText,
  Hourglass,
  Key,
  MagnifyingGlass,
  Wrench,
} from "@phosphor-icons/react/dist/ssr";
import type { Icon } from "@phosphor-icons/react";
import { ORDER_STATE_LABEL } from "@/lib/orders";
import type { OrderState } from "@/lib/tokens";
import { cn } from "@/lib/utils";

export const ORDER_STATE_META: Record<
  OrderState,
  { label: string; icon: Icon; className: string }
> = {
  recibido: {
    label: ORDER_STATE_LABEL.recibido,
    icon: ClipboardText,
    className: "bg-state-recibido text-state-recibido-ink",
  },
  diagnostico: {
    label: ORDER_STATE_LABEL.diagnostico,
    icon: MagnifyingGlass,
    className: "bg-state-diagnostico text-state-diagnostico-ink",
  },
  aprobacion: {
    label: ORDER_STATE_LABEL.aprobacion,
    icon: Hourglass,
    className: "bg-state-aprobacion text-state-aprobacion-ink",
  },
  reparacion: {
    label: ORDER_STATE_LABEL.reparacion,
    icon: Wrench,
    className: "bg-state-reparacion text-state-reparacion-ink",
  },
  listo: {
    label: ORDER_STATE_LABEL.listo,
    icon: Checks,
    className: "bg-state-listo text-state-listo-ink",
  },
  entregado: {
    label: ORDER_STATE_LABEL.entregado,
    icon: Key,
    className: "bg-state-entregado text-state-entregado-ink",
  },
};

// A speech-bubble chip with an ink edge; colour, icon and word all carry the state.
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
        "bubble-tail inline-flex items-center gap-1.5 rounded-pill border-[1.5px] border-border-strong font-sans font-bold whitespace-nowrap",
        size === "sm"
          ? "min-h-6.5 px-2.5 text-app-meta"
          : "min-h-7.5 px-3 text-app-label",
        meta.className,
        className,
      )}
    >
      <Icon aria-hidden="true" weight="bold" className="size-4 shrink-0" />
      {meta.label}
    </span>
  );
}
