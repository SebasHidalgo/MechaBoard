import type { Icon } from "@phosphor-icons/react";
import { cn } from "@/lib/utils";

// Vermilion is the shop's answer («Ya está»); every other tone stays calm.
const TONES = {
  answer: "border-border-strong bg-accent text-accent-ink",
  late: "border-border-strong bg-surface-inverse text-ink-inverse",
  plain: "border-border-strong bg-surface-paper text-ink",
  ok: "border-success bg-success-soft text-success",
  wait: "border-warning bg-warning-soft text-ink",
  error: "border-danger bg-danger-soft text-danger",
} as const;

export type BadgeTone = keyof typeof TONES;

// A small speech bubble with a tail: icon plus word, so state never rests on colour.
export function Badge({
  tone = "plain",
  icon: Glyph,
  size = "md",
  tail = true,
  className,
  children,
}: {
  tone?: BadgeTone;
  icon?: Icon;
  size?: "sm" | "md";
  tail?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-pill border-[1.5px] font-sans font-bold whitespace-nowrap",
        size === "sm"
          ? "min-h-6.5 px-2.5 text-app-meta"
          : "min-h-7.5 px-3 text-app-label",
        tail && "bubble-tail",
        TONES[tone],
        className,
      )}
    >
      {Glyph && (
        <Glyph aria-hidden="true" weight="bold" className="size-4 shrink-0" />
      )}
      {children}
    </span>
  );
}
