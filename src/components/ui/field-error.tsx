import { WarningOctagon } from "@phosphor-icons/react/dist/ssr";
import { cn } from "@/lib/utils";

// A field's problem, under the field: crimson, icon and the word, never vermilion. The id names the message alone (aria-describedby).
export function FieldError({
  id,
  className,
  children,
}: {
  id: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <p
      className={cn(
        "flex items-start gap-1.5 text-app-label font-bold text-danger",
        className,
      )}
    >
      <WarningOctagon
        aria-hidden="true"
        weight="fill"
        className="mt-px size-4.5 shrink-0"
      />
      <span>
        <span aria-hidden="true">Error: </span>
        <span id={id}>{children}</span>
      </span>
    </p>
  );
}
