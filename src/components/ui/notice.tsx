import {
  CheckCircle,
  Info,
  Warning,
  WarningOctagon,
} from "@phosphor-icons/react/dist/ssr";
import type { Icon } from "@phosphor-icons/react";
import { cn } from "@/lib/utils";

// A page's own state, not an answer to an action: an expired link, an empty list (docs/design-system.md, "Messages").
const TONES: Record<
  "info" | "success" | "warning" | "danger",
  { Icon: Icon; box: string; icon: string }
> = {
  info: {
    Icon: Info,
    box: "border-border-strong bg-surface-paper",
    icon: "text-ink",
  },
  success: {
    Icon: CheckCircle,
    box: "border-success bg-success-soft",
    icon: "text-success",
  },
  warning: {
    Icon: Warning,
    box: "border-warning bg-warning-soft",
    icon: "text-warning",
  },
  danger: {
    Icon: WarningOctagon,
    box: "border-danger bg-danger-soft",
    icon: "text-danger",
  },
};

export function Notice({
  tone = "info",
  title,
  children,
  className,
  id,
}: {
  tone?: keyof typeof TONES;
  title?: string;
  children: React.ReactNode;
  className?: string;
  // For a field it describes (aria-describedby).
  id?: string;
}) {
  const t = TONES[tone];
  return (
    <div
      id={id}
      data-notice={tone}
      className={cn(
        "flex items-start gap-3 rounded-control border-2 px-4 py-3.5",
        t.box,
        className,
      )}
    >
      <t.Icon
        aria-hidden="true"
        weight="bold"
        className={cn("mt-0.5 size-5.5 shrink-0", t.icon)}
      />
      <div className="min-w-0 flex-1">
        {title && <p className="font-bold text-pretty">{title}</p>}
        <div className={title ? "mt-0.5 text-ink-muted" : undefined}>
          {children}
        </div>
      </div>
    </div>
  );
}
