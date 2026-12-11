"use client";

import { useRouter } from "next/navigation";
import { useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { HistorySize } from "@/shared/history";
import { Chevron } from "@/components/ui/chevron";
import { selectClass } from "@/components/ui/field";

// Never changes: true once the page's scripts run, false in the server's HTML.
const unchanging = () => () => {};

// A GET form; its button stays until the scripts run (not <noscript>: a slow phone never shows it).
export function PageSize({
  size,
  sizes,
  action,
}: {
  size: HistorySize;
  sizes: readonly HistorySize[];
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
    <form method="get" action={action} className="flex items-center gap-2">
      <label className="flex items-center gap-3 text-app-label font-semibold">
        Registros por página
        <span className="relative block w-28">
          <select
            name="mostrar"
            value={shown.value}
            onChange={(e) => {
              const value = e.currentTarget.value;
              setShown({ for: size, value });
              router.push(`${action}?mostrar=${value}`);
            }}
            className={cn(selectClass, "min-h-tap numeric font-normal")}
          >
            {sizes.map((n) => (
              <option key={n} value={n}>
                {n === "todos" ? "Todos" : n}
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
