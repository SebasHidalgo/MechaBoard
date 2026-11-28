"use client";

import { useRouter } from "next/navigation";
import { useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Chevron } from "../_components/Chevron";
import { selectClass } from "../_components/styles";

// Never changes: true once the page's scripts run, false in the server's HTML.
const unchanging = () => () => {};

// How many records a page shows. A GET form, so it works before the scripts arrive; its button is
// there until they run (not <noscript>, which a phone still waiting for them never shows). With
// them, a choice applies at once. Either way the list starts again at page 1.
export function PageSize({
  size,
  sizes,
  action,
}: {
  size: number;
  sizes: readonly number[];
  action: string;
}) {
  const router = useRouter();
  const scripted = useSyncExternalStore(
    unchanging,
    () => true,
    () => false,
  );
  return (
    <form method="get" action={action} className="flex items-end gap-2">
      <label className="grid gap-1.5 text-app-label font-semibold">
        Registros por página
        <span className="relative block w-24">
          <select
            key={size}
            name="mostrar"
            defaultValue={String(size)}
            onChange={(e) =>
              router.push(`${action}?mostrar=${e.currentTarget.value}`)
            }
            className={cn(selectClass, "numeric font-normal")}
          >
            {sizes.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
          <Chevron />
        </span>
      </label>
      {!scripted && (
        <Button type="submit" variant="outline" size="sm">
          Mostrar
        </Button>
      )}
    </form>
  );
}
