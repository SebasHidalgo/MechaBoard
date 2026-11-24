import { formatColones } from "@/lib/money";
import { cn } from "@/lib/utils";

// Integer céntimos in, ₡104.412 out; tabular figures so columns line up.
export function Money({
  centimos,
  className,
  struck = false,
}: {
  centimos: number;
  className?: string;
  struck?: boolean;
}) {
  const Tag = struck ? "s" : "span";
  return (
    <Tag className={cn("numeric whitespace-nowrap", className)}>
      {formatColones(centimos)}
    </Tag>
  );
}
