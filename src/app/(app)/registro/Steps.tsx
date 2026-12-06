import { Check } from "@phosphor-icons/react/dist/ssr";
import { cn } from "@/lib/utils";

// Where the person is in opening their shop: done in ink, the current one vermilion, the rest blank.
export function Steps({
  labels,
  current,
}: {
  labels: string[];
  current: number;
}) {
  return (
    <ol
      className="mt-5 grid gap-2"
      style={{
        gridTemplateColumns: `repeat(${labels.length}, minmax(0, 1fr))`,
      }}
      aria-label="Pasos"
    >
      {labels.map((label, i) => {
        const done = i < current;
        const now = i === current;
        return (
          <li
            key={label}
            aria-current={now ? "step" : undefined}
            className="grid gap-1.5"
          >
            <span
              aria-hidden="true"
              className={cn(
                "h-2.5 rounded-full border-2 border-border-strong",
                done && "bg-ink",
                now && "bg-accent",
                !done && !now && "border-border-subtle bg-surface-raised",
              )}
            />
            <span
              className={cn(
                "flex items-center gap-1 text-app-meta whitespace-nowrap sm:text-app-label",
                now ? "font-bold text-ink" : "text-ink-muted",
              )}
            >
              {done && (
                <Check
                  aria-hidden="true"
                  weight="bold"
                  className="size-4 max-[399px]:hidden"
                />
              )}
              {i + 1}. {label}
              {done && <span className="sr-only"> (listo)</span>}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
