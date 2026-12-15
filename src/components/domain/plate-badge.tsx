import { cn } from "@/lib/utils";

// Fixed steps, as the plate face: a title that grows with the window reads as a different plate (F2-F5).
const sizes = {
  sm: "rounded-[0.375rem] border-[1.5px] px-[0.45em] py-[0.12em] text-[0.9375rem]",
  md: "rounded-plate border-2 px-[0.4em] pt-[0.16em] pb-[0.12em] text-[1.75rem]",
  lg: "rounded-plate border-2 px-[0.4em] pt-[0.16em] pb-[0.12em] text-[2.25rem] md:text-[2.75rem] lg:text-[3.5rem]",
} as const;

// Costa Rican plate: white field, ink frame, mono lettering; optional vermilion last digit.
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
        "inline-flex flex-col items-center border-border-strong bg-surface-raised leading-none whitespace-nowrap text-ink",
        sizes[size],
        className,
      )}
      aria-label={`Placa ${plate}`}
    >
      {size !== "sm" && (
        <span
          aria-hidden="true"
          className="pb-[0.2em] font-sans text-[max(0.6875rem,0.2em)] font-bold tracking-[0.22em] text-ink-muted uppercase"
        >
          Costa Rica
        </span>
      )}
      <span aria-hidden="true" className="plate-text">
        {body}
        {digit && (
          <span className="ml-[0.05em] rounded-[0.12em] bg-accent px-[0.08em]">
            {plate.slice(-1)}
          </span>
        )}
      </span>
    </span>
  );
}
