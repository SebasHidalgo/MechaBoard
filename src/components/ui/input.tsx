import { cn } from "@/lib/utils";
import { fieldClass } from "./field";

function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(fieldClass, "min-h-12", className)}
      {...props}
    />
  );
}

export { Input };
