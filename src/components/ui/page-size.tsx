"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import type { HistorySize } from "@/shared/history";
import { Select } from "@/components/ui/select";
import { useHydrated } from "@/lib/use-hydrated";

// A GET form; its button stays until the scripts run (not <noscript>: a slow phone never shows it), beside the row and out of its flow, so its going moves nothing.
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
  const id = useId();
  const scripted = useHydrated();
  // What the select shows: the choice just made, until the page's own size (back, forward) differs.
  const [shown, setShown] = useState({ for: size, value: String(size) });
  if (shown.for !== size) setShown({ for: size, value: String(size) });
  return (
    <form
      method="get"
      action={action}
      className="relative flex items-center gap-3"
    >
      <label
        id={`${id}-label`}
        htmlFor={id}
        className="text-app-label font-semibold"
      >
        Registros por página
      </label>
      <div className="w-28">
        <Select
          id={id}
          name="mostrar"
          labelId={`${id}-label`}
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
        <Button
          type="submit"
          variant="outline"
          size="sm"
          className="absolute top-0 right-full mr-2 px-3"
        >
          Ver
        </Button>
      )}
    </form>
  );
}
