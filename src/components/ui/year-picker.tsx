"use client";

import {
  CalendarBlank,
  CaretLeft,
  CaretRight,
} from "@phosphor-icons/react/dist/ssr";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type KeyboardEvent,
} from "react";
import { useHydrated } from "@/lib/use-hydrated";
import { cn } from "@/lib/utils";
import { fieldClass } from "./field";
import { setNative } from "./native-value";
import { focusNext } from "./select";
import { canPop, follow } from "./top-layer";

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

// A tap leaves the focus in the grid (the box takes no mouse focus): it follows the page there; a key on the button keeps it there.
const paged = (button: HTMLButtonElement, last: boolean) =>
  last || document.activeElement !== button;

// Pages end at the last year allowed: page 0 is the current years.
const pageOf = (year: number, last: number) =>
  Math.max(0, Math.floor((last - year) / PAGE));
const yearsOf = (page: number, last: number) =>
  Array.from({ length: PAGE }, (_, i) => last - PAGE * (page + 1) + 1 + i);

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
  const box = useRef<HTMLDivElement>(null);
  const [layer] = useState(canPop);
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

  // Opening and the grid's own keys take the focus to the year; a paging button keeps it, unless it turns off (F2-H3).
  const moving = useRef(false);
  useEffect(() => {
    if (!open || focus === null || !moving.current) return;
    grid.current
      ?.querySelector<HTMLButtonElement>(`[data-year="${focus}"]`)
      ?.focus({ preventScroll: layer });
  }, [open, focus, page, layer]);

  // In the top layer as the Select's list, whole where it shows (F2-F4); else below the field, brought into view.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    if (!layer) {
      if (open) el.scrollIntoView({ block: "nearest" });
      return;
    }
    if (!open) {
      if (el.matches(":popover-open")) el.hidePopover();
      return;
    }
    if (!el.matches(":popover-open")) el.showPopover();
    return follow(el);
  }, [open, layer]);

  const show = () => {
    const p = chosen ? pageOf(chosen, last) : 0;
    moving.current = true;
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
    moving.current = true;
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
            ref={box}
            id={dialog}
            role="dialog"
            aria-label="Elegir el año"
            popover={layer ? "manual" : undefined}
            hidden={layer ? undefined : !open}
            onMouseDown={(e) => e.preventDefault()}
            className={cn(
              "rounded-control border-2 border-border-strong bg-surface-raised p-2 text-ink shadow-lifted sm:max-w-sm",
              layer
                ? "fixed inset-auto m-0 overflow-y-auto overscroll-contain"
                : "absolute inset-x-0 top-full z-popover mt-1",
            )}
          >
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                aria-label="Años anteriores"
                disabled={page >= lastPage}
                onClick={(e) => {
                  moving.current = paged(e.currentTarget, page + 1 >= lastPage);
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
                onClick={(e) => {
                  moving.current = paged(e.currentTarget, page - 1 === 0);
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
