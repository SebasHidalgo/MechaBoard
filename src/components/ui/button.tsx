import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "radix-ui";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 rounded-control border-2 font-sans font-bold whitespace-nowrap transition-[background-color,color,transform] duration-(--duration-fast) ease-standard select-none focus-visible:outline-3 focus-visible:outline-offset-3 focus-visible:outline-focus active:translate-y-px disabled:pointer-events-none disabled:border-border-subtle disabled:bg-surface-sunken disabled:text-ink-muted [&_svg]:size-5 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        primary:
          "border-border-strong bg-primary text-primary-foreground hover:bg-surface-raised",
        ink: "border-surface-inverse bg-surface-inverse text-accent hover:bg-surface-inverse-hover",
        outline:
          "border-border-strong bg-surface-raised text-ink hover:bg-surface-sunken",
        ghost:
          "border-transparent bg-transparent text-ink underline-offset-4 hover:underline",
        destructive:
          "border-danger bg-danger text-danger-ink hover:bg-surface-raised hover:text-danger",
      },
      size: {
        sm: "min-h-tap px-4 text-base",
        md: "min-h-12 px-5 text-app-field",
        lg: "min-h-14 px-6 text-lg",
        icon: "size-tap",
      },
    },
    defaultVariants: { variant: "primary", size: "md" },
  },
);

function Button({
  className,
  variant,
  size,
  asChild = false,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & { asChild?: boolean }) {
  const Comp = asChild ? Slot.Root : "button";
  return (
    <Comp
      data-slot="button"
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  );
}

export { Button, buttonVariants };
