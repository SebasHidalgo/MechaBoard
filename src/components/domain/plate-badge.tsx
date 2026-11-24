import { cn } from "@/lib/utils";

const sizes = {
  sm: "text-[1.15rem] border-2",
  md: "text-[2.1rem] border-3 shadow-[inset_0_0_0_2px_var(--color-surface-raised),inset_0_0_0_3.5px_var(--color-border-strong)]",
  lg: "text-[clamp(2.6rem,5vw,4rem)] border-3 shadow-[inset_0_0_0_2px_var(--color-surface-raised),inset_0_0_0_3.5px_var(--color-border-strong)]",
} as const;

// Costa Rican plate: white field, ink frame, condensed lettering; optional yellow last digit.
export function PlateBadge({
  plate,
  size = "md",
  digit = false,
  className,
}: {
  plate: string;
  size?: keyof typeof sizes;
  digit?: boolean;
  className?: string;
}) {
  const body = digit ? plate.slice(0, -1) : plate;
  return (
    <span
      className={cn(
        "inline-flex flex-col items-center rounded-[0.14em] border-border-strong bg-surface-raised px-[0.32em] pt-[0.12em] pb-[0.1em] font-display leading-none whitespace-nowrap text-ink",
        sizes[size],
        className,
      )}
      aria-label={`Placa ${plate}`}
    >
      {size !== "sm" && (
        <span
          aria-hidden="true"
          className="pb-[0.14em] font-sans text-[max(0.6875rem,0.19em)] font-bold tracking-[0.22em] text-ink-muted uppercase"
        >
          Costa Rica
        </span>
      )}
      <span aria-hidden="true" className="display-plate numeric">
        {body}
        {digit && (
          <span className="ml-[0.05em] bg-accent px-[0.06em] shadow-[0_0_0_2px_var(--color-border-strong)]">
            {plate.slice(-1)}
          </span>
        )}
      </span>
    </span>
  );
}
