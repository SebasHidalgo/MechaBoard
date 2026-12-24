import { Check } from "@phosphor-icons/react/dist/ssr";
import { cn } from "@/lib/utils";

// A choice of options as equal tiles (docs/design-system.md, "Option tiles"): chosen, a tile fills and ticks its corner; nothing grows or moves.

const tile =
  "group/tile relative flex min-h-tap-lg min-w-0 items-stretch rounded-control border-2 border-border-field bg-surface-raised text-left leading-tight font-bold text-ink transition-colors duration-(--duration-fast) ease-standard select-none hover:border-border-strong aria-pressed:border-border-strong aria-pressed:bg-surface-inverse aria-pressed:text-ink-inverse has-checked:border-border-strong has-checked:bg-surface-inverse has-checked:text-ink-inverse";
// The words beside the corner's gutter: «Herramientas» fits two tiles to a 360 px phone.
const words = "flex min-w-0 flex-1 items-center py-2 pr-8 pl-3";
const ring =
  "focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus";

/** The tiles' grid: one column under 19 rem of room, two from there, three from 28 and four from 42; every row as tall as the tallest. */
export function OptionTiles({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div className="@container">
      <div
        {...props}
        className={cn(
          "grid auto-rows-fr gap-2 @[19rem]:grid-cols-2 @md:grid-cols-3 @2xl:grid-cols-4",
          className,
        )}
      />
    </div>
  );
}

// The corner's check: always drawn, so the state never rests on colour alone.
function Corner() {
  return (
    <span
      aria-hidden="true"
      className="pointer-events-none absolute top-1.5 right-1.5 grid size-5 place-items-center rounded-pill border-2 border-border-field bg-surface-raised text-ink group-has-checked/tile:border-ink-inverse group-aria-pressed/tile:border-ink-inverse"
    >
      <Check
        weight="bold"
        className="size-3 opacity-0 group-has-checked/tile:opacity-100 group-aria-pressed/tile:opacity-100"
      />
    </span>
  );
}

/** A tile that acts at once (step 3's shortcuts, step 5's kinds): a button, pressed while chosen. */
export function OptionButton({
  pressed,
  className,
  children,
  ...props
}: Omit<React.ComponentProps<"button">, "type"> & { pressed: boolean }) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      {...props}
      className={cn(tile, ring, "cursor-pointer", className)}
    >
      <span className={words}>
        <span className="min-w-0">{children}</span>
      </span>
      <Corner />
    </button>
  );
}

/** A tile that is a form's checkbox (step 6), the same before the scripts; `extra` sits inside it, beside the words. */
export function OptionCheckbox({
  input,
  label,
  extra,
  className,
  labelClassName,
}: {
  // The checkbox itself, visually hidden: the tile draws it.
  input: React.ReactNode;
  label: React.ReactNode;
  extra?: React.ReactNode;
  className?: string;
  labelClassName?: string;
}) {
  return (
    <div
      className={cn(
        tile,
        "has-[input[type=checkbox]:focus-visible]:outline-3 has-[input[type=checkbox]:focus-visible]:outline-offset-2 has-[input[type=checkbox]:focus-visible]:outline-focus",
        extra && "pr-8",
        className,
      )}
    >
      {/* The whole tile is the label's: its layer under `extra` takes every other tap. */}
      <label
        className={cn(
          words,
          "cursor-pointer after:absolute after:inset-0",
          extra && "pr-2",
          labelClassName,
        )}
      >
        {input}
        <span className="min-w-0">{label}</span>
      </label>
      {extra}
      <Corner />
    </div>
  );
}
