import {
  CircleAlert,
  CircleCheck,
  Info,
  TriangleAlert,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";

// A page's own state, not an answer to an action: an expired link, an empty list (docs/design-system.md, "Messages").
const TONES: Record<
  "info" | "success" | "warning" | "danger",
  { Icon: LucideIcon; box: string; icon: string }
> = {
  info: { Icon: Info, box: "border-border-strong", icon: "text-ink" },
  success: { Icon: CircleCheck, box: "border-success", icon: "text-success" },
  warning: {
    Icon: TriangleAlert,
    box: "border-border-strong",
    icon: "text-ink",
  },
  danger: { Icon: CircleAlert, box: "border-danger", icon: "text-danger" },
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
        "flex items-start gap-3 rounded-control border-2 bg-surface-raised p-3",
        t.box,
        className,
      )}
    >
      <t.Icon
        aria-hidden="true"
        strokeWidth={2.5}
        className={cn("mt-0.5 size-5 shrink-0", t.icon)}
      />
      <div className="min-w-0 flex-1">
        {title && <p className="font-bold">{title}</p>}
        <div className={title ? "text-ink-muted" : undefined}>{children}</div>
      </div>
    </div>
  );
}
