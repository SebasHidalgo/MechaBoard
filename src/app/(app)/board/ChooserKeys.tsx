"use client";

import { ChevronRight, KeyRound } from "lucide-react";
import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { KeySvg, Peg } from "./parts";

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

function ChooseForm({
  shop,
  next,
  onChoose,
  className,
  children,
}: {
  shop: Shop;
  next: string;
  onChoose: () => void;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <form
      action="/auth/taller"
      method="post"
      className={className}
      onSubmit={onChoose}
    >
      <input type="hidden" name="shopId" value={shop.shopId} />
      <input type="hidden" name="next" value={next} />
      {children}
    </form>
  );
}

// A static submit button over the whole key; what swings inside ignores the pointer, so taps land.
export function ChooserKeys({ shops, next }: { shops: Shop[]; next: string }) {
  const [chosen, setChosen] = useChosen();
  return shops.map((s, i) => {
    const entering = chosen === s.shopId;
    return (
      <li key={s.shopId} className="flex shrink-0 flex-col items-center">
        <Peg n={i + 1} />
        <ChooseForm
          shop={s}
          next={next}
          onChoose={() => setChosen(s.shopId)}
          className="w-full"
        >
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
                  <span className="font-display text-app-title leading-tight font-black [overflow-wrap:anywhere] font-stretch-88%">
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
        </ChooseForm>
      </li>
    );
  });
}

// Phones: the shops as whole-name buttons on the tag, where the thumb reaches.
export function ChooserList({ shops, next }: { shops: Shop[]; next: string }) {
  const [chosen, setChosen] = useChosen();
  return (
    <ul className="mb-2 grid gap-2 lg:hidden">
      {shops.map((s) => {
        const entering = chosen === s.shopId;
        return (
          <li key={s.shopId}>
            <ChooseForm
              shop={s}
              next={next}
              onChoose={() => setChosen(s.shopId)}
            >
              <button
                type="submit"
                disabled={chosen !== null && !entering}
                aria-busy={entering || undefined}
                className={cn(
                  "flex min-h-tap-lg w-full cursor-pointer touch-manipulation items-center gap-3 rounded-control border-3 border-border-strong bg-surface-raised px-3 py-2.5 text-left text-ink [-webkit-tap-highlight-color:transparent] focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus active:bg-accent disabled:cursor-default disabled:opacity-50",
                  entering && "bg-accent",
                )}
              >
                <KeyRound
                  aria-hidden="true"
                  strokeWidth={2.5}
                  className="size-6 shrink-0"
                />
                <span className="min-w-0 flex-1">
                  <span className="block font-display text-app-title leading-tight font-black [overflow-wrap:anywhere] font-stretch-88%">
                    <span className="sr-only">Entrar a </span>
                    {s.shopName}
                  </span>
                  <span className="block text-app-label font-semibold text-ink-muted">
                    {entering ? "Entrando…" : s.roleLabel}
                  </span>
                </span>
                <ChevronRight
                  aria-hidden="true"
                  strokeWidth={2.5}
                  className="size-5 shrink-0"
                />
              </button>
            </ChooseForm>
          </li>
        );
      })}
    </ul>
  );
}
