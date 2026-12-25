import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "radix-ui";
import { cn } from "@/lib/utils";
import { PressButton } from "./press-button";

// Pills with a poster label; a press lands (the ink offset closes), the box never moves.
const buttonVariants = cva(
  "inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 rounded-pill border-2 font-display font-extrabold tracking-[0.01em] whitespace-nowrap transition-[background-color,color,box-shadow] duration-(--duration-fast) ease-standard select-none focus-visible:outline-3 focus-visible:outline-offset-3 focus-visible:outline-focus disabled:pointer-events-none disabled:border-border-subtle disabled:bg-surface-sunken disabled:text-ink-muted disabled:shadow-none [&_svg]:size-5 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        primary:
          "border-border-strong bg-accent text-accent-ink shadow-[0_3px_0_var(--color-ink)] hover:bg-accent-hover active:bg-accent-press active:shadow-[0_1px_0_var(--color-ink)]",
        ink: "border-surface-inverse bg-surface-inverse text-ink-inverse hover:bg-surface-inverse-hover active:bg-surface-inverse-hover",
        outline:
          "border-border-strong bg-surface-paper text-ink hover:bg-surface active:bg-surface-sunken",
        ghost:
          "border-transparent bg-transparent font-sans font-bold tracking-normal text-ink underline-offset-4 hover:underline active:bg-surface-sunken",
        destructive:
          "border-danger bg-danger text-danger-ink hover:bg-surface-raised hover:text-danger active:bg-danger-soft active:text-danger",
      },
      size: {
        sm: "min-h-tap px-4 text-[1.0625rem]",
        md: "min-h-12 px-5 text-[1.1875rem]",
        lg: "min-h-14 px-7 text-[1.3125rem]",
        icon: "size-tap",
      },
    },
    compoundVariants: [
      { variant: "ghost", size: "sm", className: "text-app-body" },
      { variant: "ghost", size: "md", className: "text-app-field" },
      { variant: "ghost", size: "lg", className: "text-app-field" },
    ],
    defaultVariants: { variant: "primary", size: "md" },
  },
);

/** A button only the page without its scripts needs, over its field's label row: out of the flow, so its going moves nothing (F2-J5). */
export const overLabel = "absolute right-0 bottom-full mb-1";

function Button({
  className,
  variant,
  size,
  asChild = false,
  pending,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean;
    // For a button that waits for its own answer, true meanwhile: held, never disabled.
    pending?: boolean;
  }) {
  const styles = cn(buttonVariants({ variant, size, className }));
  if (pending !== undefined)
    return <PressButton pending={pending} className={styles} {...props} />;
  const Comp = asChild ? Slot.Root : "button";
  return <Comp data-slot="button" className={styles} {...props} />;
}

export { Button, buttonVariants };
