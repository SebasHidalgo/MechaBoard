"use client";

import { useRouter } from "next/navigation";
import { useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import type { HistorySize } from "@/shared/history";
import { Select } from "@/components/ui/select";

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
    <form method="get" action={action} className="flex items-center gap-3">
      <label
        id="mostrar-label"
        htmlFor="mostrar"
        className="text-app-label font-semibold"
      >
        Registros por página
      </label>
      <div className="w-28">
        <Select
          id="mostrar"
          name="mostrar"
          labelId="mostrar-label"
          placeholder={String(size)}
          options={sizes.map((n) => ({
            value: String(n),
            label: n === "todos" ? "Todos" : String(n),
          }))}
          value={shown.value}
          onValue={(value) => {
            setShown({ for: size, value });
            router.push(`${action}?mostrar=${value}`);
          }}
          advance={false}
          className="min-h-tap numeric"
        />
      </div>
      {!scripted && (
        <Button type="submit" variant="outline" size="sm">
          Mostrar
        </Button>
      )}
    </form>
  );
}
