import { cn } from "@/lib/utils";
import { fieldClass } from "./field";

function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(fieldClass, "min-h-28 py-2.5 leading-snug", className)}
      {...props}
    />
  );
}

export { Textarea };
