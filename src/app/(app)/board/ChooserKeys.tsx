"use client";

import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { KeySvg, Peg } from "./parts";

type Shop = { shopId: string; shopName: string; roleLabel: string };

// Each key is a submit button in a plain HTML form: the POST works without JavaScript and never
// waits on an animation. The button is a static box over the whole key and tag; everything that
// swings inside it ignores the pointer, so a tap always lands on the button.
export function ChooserKeys({ shops, next }: { shops: Shop[]; next: string }) {
  const [chosen, setChosen] = useState<string | null>(null);
  // Back from /app through the browser's cache: the keys are usable again.
  useEffect(() => {
    const reset = (e: PageTransitionEvent) => e.persisted && setChosen(null);
    window.addEventListener("pageshow", reset);
    return () => window.removeEventListener("pageshow", reset);
  }, []);

  return shops.map((s, i) => {
    const entering = chosen === s.shopId;
    return (
      <li key={s.shopId} className="flex shrink-0 flex-col items-center">
        <Peg n={i + 1} />
        <form
          action="/auth/taller"
          method="post"
          className="w-full"
          onSubmit={() => setChosen(s.shopId)}
        >
          <input type="hidden" name="shopId" value={s.shopId} />
          <input type="hidden" name="next" value={next} />
          <button
            type="submit"
            disabled={chosen !== null && !entering}
            aria-busy={entering || undefined}
            className="key-hang group block w-full cursor-pointer touch-manipulation rounded-chip select-none [-webkit-tap-highlight-color:transparent] focus-visible:outline-none disabled:cursor-default"
          >
            <span
              className="key-swing pointer-events-none flex w-full flex-col items-center"
              style={{ "--i": i } as React.CSSProperties}
            >
              <span className="key-nudge flex w-full flex-col items-center">
                <KeySvg />
                <span
                  className={cn(
                    "mt-[-4px] flex min-h-tap w-full flex-col gap-1 rounded-chip border-3 border-border-strong bg-surface-raised px-2.5 pt-3 pb-2.5 text-left text-ink transition-colors duration-(--duration-fast) ease-standard group-hover:bg-surface-sunken group-focus-visible:bg-accent group-focus-visible:outline-3 group-focus-visible:outline-offset-3 group-focus-visible:outline-focus group-active:bg-accent group-active:transition-none group-disabled:opacity-50",
                    entering && "bg-accent",
                  )}
                >
                  <span className="line-clamp-2 font-display text-app-title leading-tight font-black font-stretch-88%">
                    <span className="sr-only">Entrar a </span>
                    {s.shopName}
                  </span>
                  <span className="text-app-label font-semibold text-ink-muted group-hover:text-ink">
                    {entering ? "Entrando…" : s.roleLabel}
                  </span>
                </span>
              </span>
            </span>
          </button>
        </form>
      </li>
    );
  });
}
