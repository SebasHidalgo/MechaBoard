"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { BOARD_HREF, boardHref } from "@/lib/board";
import { useHydrated } from "@/lib/use-hydrated";

/** Whose orders the board shows (docs/f3.md, R11): a GET form; its button, last in the row, goes once the scripts run and moves nothing. */
export function MechanicFilter({
  query,
  mechanic = "",
  mine,
  mechanics,
}: {
  query: string;
  mechanic?: string;
  mine: string | null;
  mechanics: { id: string; name: string; open: number }[];
}) {
  const router = useRouter();
  const id = useId();
  const scripted = useHydrated();
  // What the select shows: the choice just made, until the address's own differs.
  const [shown, setShown] = useState({ for: mechanic, value: mechanic });
  if (shown.for !== mechanic) setShown({ for: mechanic, value: mechanic });
  const known = !mechanic || mechanics.some((m) => m.id === mechanic);
  return (
    <form
      method="get"
      action={BOARD_HREF}
      className="flex w-76 max-w-full gap-2"
    >
      {query && <input type="hidden" name="q" value={query} />}
      <input type="hidden" name="ver" value="mecanico" />
      <div className="w-60">
        <Select
          id={id}
          name="mecanico"
          aria-label="Por mecánico"
          options={[
            { value: "", label: "Todos los mecánicos" },
            ...mechanics.map((m) => ({
              value: m.id,
              label: m.name,
              note: String(m.open),
            })),
            ...(known
              ? []
              : [{ value: mechanic, label: "Alguien que no está" }]),
          ]}
          value={shown.value}
          onValue={(value) => {
            setShown({ for: mechanic, value });
            router.push(
              boardHref(
                value
                  ? { query, only: "mecanico", mechanic: value }
                  : { query, only: null },
                mine,
              ),
              { scroll: false },
            );
          }}
          advance={false}
          className="min-h-tap"
        />
      </div>
      {!scripted && (
        <Button type="submit" variant="outline" size="sm" className="px-3">
          Ver
        </Button>
      )}
    </form>
  );
}
