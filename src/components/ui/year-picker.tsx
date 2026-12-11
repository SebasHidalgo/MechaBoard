"use client";

import {
  CalendarBlank,
  CaretLeft,
  CaretRight,
} from "@phosphor-icons/react/dist/ssr";
import {
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type KeyboardEvent,
} from "react";
import { useHydrated } from "@/lib/use-hydrated";
import { cn } from "@/lib/utils";
import { fieldClass } from "./field";
import { focusNext } from "./select";

// A year: typed, or picked from a dozen at a time (docs/forms.md, "The year"); before the scripts, a number field.

const PAGE = 12;
const COLUMNS = 4;

type Props = Omit<
  ComponentProps<"input">,
  "type" | "min" | "max" | "value" | "onChange"
> & {
  id: string;
  name: string;
  first: number;
  last: number;
  defaultValue?: string;
};

// Pages end at the last year allowed: page 0 is the current years.
const pageOf = (year: number, last: number) =>
  Math.max(0, Math.floor((last - year) / PAGE));
const yearsOf = (page: number, last: number) =>
  Array.from({ length: PAGE }, (_, i) => last - PAGE * (page + 1) + 1 + i);

function setNative(el: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value",
  )?.set?.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

export function YearPicker({
  id,
  name,
  first,
  last,
  defaultValue,
  className,
  ...props
}: Props) {
  const live = useHydrated();
  const wrap = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState(0);
  const [focus, setFocus] = useState<number | null>(null);
  const [now, setNow] = useState(defaultValue ?? "");
  const lastPage = pageOf(first, last);
  const years = yearsOf(page, last);
  const dialog = `${id}-years`;
  const typed = Number(now);
  const chosen =
    now && Number.isInteger(typed) && typed >= first && typed <= last
      ? typed
      : null;

  useEffect(() => {
    if (!open || focus === null) return;
    grid.current
      ?.querySelector<HTMLButtonElement>(`[data-year="${focus}"]`)
      ?.focus();
  }, [open, focus, page]);

  const show = () => {
    const p = chosen ? pageOf(chosen, last) : 0;
    setPage(p);
    setFocus(chosen ?? last - 1);
    setOpen(true);
  };
  const hide = (back: boolean) => {
    setOpen(false);
    setFocus(null);
    if (back) field.current?.focus();
  };
  const pick = (year: number) => {
    const el = field.current;
    if (!el) return;
    setNative(el, String(year));
    hide(false);
    if (wrap.current) focusNext(wrap.current);
  };
  const go = (year: number) => {
    const y = Math.max(first, Math.min(last, year));
    setPage(pageOf(y, last));
    setFocus(y);
  };
  const onGridKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (focus === null) return;
    const step: Record<string, number> = {
      ArrowLeft: -1,
      ArrowRight: 1,
      ArrowUp: -COLUMNS,
      ArrowDown: COLUMNS,
      PageUp: -PAGE,
      PageDown: PAGE,
    };
    if (e.key in step) {
      e.preventDefault();
      go(focus + step[e.key]);
    } else if (e.key === "Home" || e.key === "End") {
      e.preventDefault();
      go(e.key === "Home" ? years[0] : years[PAGE - 1]);
    }
  };

  return (
    <div
      ref={wrap}
      className="relative"
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          e.preventDefault();
          e.stopPropagation();
          hide(true);
        }
      }}
      onBlur={(e) => {
        if (open && !wrap.current?.contains(e.relatedTarget as Node | null))
          hide(false);
      }}
    >
      <input
        {...props}
        ref={field}
        id={id}
        name={name}
        // The same field before and after the scripts: a year typed meanwhile stays.
        type={live ? "text" : "number"}
        min={live ? undefined : first}
        max={live ? undefined : last}
        inputMode="numeric"
        autoComplete="off"
        maxLength={4}
        defaultValue={defaultValue}
        onChange={(e) => setNow(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" && e.altKey) {
            e.preventDefault();
            show();
          }
        }}
        className={cn(
          fieldClass,
          "min-h-13 numeric",
          live && "pr-14",
          className,
        )}
      />
      {live && (
        <>
          <button
            type="button"
            aria-label="Elegir el año"
            aria-haspopup="dialog"
            aria-expanded={open}
            aria-controls={dialog}
            disabled={props.disabled}
            // Safari focuses no tapped button: the press would blur the open grid and close it first.
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => (open ? hide(true) : show())}
            className="absolute top-1/2 right-1 grid size-tap -translate-y-1/2 cursor-pointer place-items-center rounded-[0.625rem] text-ink hover:bg-surface-sunken focus-visible:outline-3 focus-visible:outline-offset-[-3px] focus-visible:outline-focus disabled:cursor-not-allowed disabled:text-ink-muted"
          >
            <CalendarBlank
              aria-hidden="true"
              weight="bold"
              className="size-6"
            />
          </button>
          <div
            id={dialog}
            role="dialog"
            aria-label="Elegir el año"
            hidden={!open}
            onMouseDown={(e) => e.preventDefault()}
            className="absolute inset-x-0 top-full z-popover mt-1 rounded-control border-2 border-border-strong bg-surface-raised p-2 shadow-lifted sm:max-w-sm"
          >
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                aria-label="Años anteriores"
                disabled={page >= lastPage}
                onClick={() => {
                  setPage(page + 1);
                  setFocus(yearsOf(page + 1, last).at(-1) ?? null);
                }}
                className="grid size-tap cursor-pointer place-items-center rounded-pill hover:bg-surface-sunken focus-visible:outline-3 focus-visible:outline-focus disabled:cursor-not-allowed disabled:text-ink-muted"
              >
                <CaretLeft
                  aria-hidden="true"
                  weight="bold"
                  className="size-5"
                />
              </button>
              <p aria-live="polite" className="numeric font-bold">
                {Math.max(first, years[0])}–{years[PAGE - 1]}
              </p>
              <button
                type="button"
                aria-label="Años siguientes"
                disabled={page === 0}
                onClick={() => {
                  setPage(page - 1);
                  setFocus(yearsOf(page - 1, last)[0]);
                }}
                className="grid size-tap cursor-pointer place-items-center rounded-pill hover:bg-surface-sunken focus-visible:outline-3 focus-visible:outline-focus disabled:cursor-not-allowed disabled:text-ink-muted"
              >
                <CaretRight
                  aria-hidden="true"
                  weight="bold"
                  className="size-5"
                />
              </button>
            </div>
            <div
              ref={grid}
              role="group"
              aria-label={`De ${Math.max(first, years[0])} a ${years[PAGE - 1]}`}
              onKeyDown={onGridKey}
              className="mt-1 grid grid-cols-4 gap-1"
            >
              {years.map((y) =>
                // Before the first year: blank space, nothing to name.
                y < first || y > last ? (
                  <span key={y} aria-hidden="true" />
                ) : (
                  <button
                    key={y}
                    type="button"
                    data-year={y}
                    tabIndex={y === focus ? 0 : -1}
                    aria-pressed={y === chosen}
                    onClick={() => pick(y)}
                    onFocus={() => setFocus(y)}
                    className={cn(
                      "min-h-tap cursor-pointer rounded-[0.625rem] numeric text-app-field hover:bg-surface-sunken focus-visible:outline-3 focus-visible:outline-offset-[-3px] focus-visible:outline-focus",
                      y === chosen &&
                        "bg-surface-inverse font-bold text-ink-inverse hover:bg-surface-inverse-hover",
                    )}
                  >
                    {y}
                  </button>
                ),
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
