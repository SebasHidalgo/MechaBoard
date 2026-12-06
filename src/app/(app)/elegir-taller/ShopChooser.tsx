"use client";

import { CaretRight } from "@phosphor-icons/react/dist/ssr";
import { useEffect, useState } from "react";
import { initials } from "@/lib/initials";
import { cn } from "@/lib/utils";

type Shop = { shopId: string; shopName: string; roleLabel: string };

// One shop at a time: once chosen, the others wait; back through the browser's cache, all are usable again.
function useChosen() {
  const [chosen, setChosen] = useState<string | null>(null);
  useEffect(() => {
    const reset = (e: PageTransitionEvent) => e.persisted && setChosen(null);
    window.addEventListener("pageshow", reset);
    return () => window.removeEventListener("pageshow", reset);
  }, []);
  return [chosen, setChosen] as const;
}

// Each shop is one whole-name button, a plain form post, so it works before the scripts.
export function ShopChooser({ shops, next }: { shops: Shop[]; next: string }) {
  const [chosen, setChosen] = useChosen();
  return (
    <ul className="divide-y-2 divide-border-subtle border-y-2 border-border-subtle">
      {shops.map((s) => {
        const entering = chosen === s.shopId;
        return (
          <li key={s.shopId}>
            <form
              action="/auth/taller"
              method="post"
              onSubmit={() => setChosen(s.shopId)}
            >
              <input type="hidden" name="shopId" value={s.shopId} />
              <input type="hidden" name="next" value={next} />
              <button
                type="submit"
                disabled={chosen !== null && !entering}
                aria-busy={entering || undefined}
                className={cn(
                  "flex min-h-tap-lg w-full cursor-pointer touch-manipulation items-center gap-4 rounded-control px-2 py-3.5 text-left text-ink transition-colors duration-(--duration-fast) ease-standard hover:bg-surface-paper focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-focus active:bg-surface-sunken disabled:cursor-default disabled:opacity-50",
                  entering && "bg-surface-paper",
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "grid size-12 shrink-0 place-items-center rounded-control border-2 border-border-strong font-display text-[1.25rem] font-extrabold",
                    entering ? "bg-accent" : "bg-surface-paper",
                  )}
                >
                  {initials(s.shopName)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-display text-app-title leading-tight font-extrabold [overflow-wrap:anywhere]">
                    <span className="sr-only">Entrar a </span>
                    {s.shopName}
                  </span>
                  <span className="block text-app-label font-bold text-ink-muted">
                    {entering ? "Entrando…" : s.roleLabel}
                  </span>
                </span>
                <CaretRight
                  aria-hidden="true"
                  weight="bold"
                  className="size-5 shrink-0"
                />
              </button>
            </form>
          </li>
        );
      })}
    </ul>
  );
}
