import { brand } from "@/lib/brand";
import { cn } from "@/lib/utils";

// The product's name set in the poster face; size comes from the caller.
export function Wordmark({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "font-display leading-none font-black tracking-[0.005em]",
        className,
      )}
    >
      {brand.name}
    </span>
  );
}
