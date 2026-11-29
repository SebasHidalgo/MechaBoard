"use client";

import { useRouter } from "next/navigation";
import { useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Chevron } from "../_components/Chevron";
import { selectClass } from "../_components/styles";

// Never changes: true once the page's scripts run, false in the server's HTML.
const unchanging = () => () => {};

// How many records a page shows. A GET form, so it works before the scripts arrive; its button is
// there until they run (not <noscript>, which a phone still waiting for them never shows). With
// them, a choice applies at once (an arrow key on Windows' closed select is a choice) and the focus
// stays here for the next one. Either way the list starts again at page 1.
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
  // What the select shows: the choice just made, until the page's own size (back, forward) differs.
  const [shown, setShown] = useState({ for: size, value: String(size) });
  if (shown.for !== size) setShown({ for: size, value: String(size) });
  return (
    <form method="get" action={action} className="flex items-end gap-2">
      <label className="grid gap-1.5 text-app-label font-semibold">
        Registros por página
        <span className="relative block w-24">
          <select
            name="mostrar"
            value={shown.value}
            onChange={(e) => {
              const value = e.currentTarget.value;
              setShown({ for: size, value });
              router.push(`${action}?mostrar=${value}`);
            }}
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
