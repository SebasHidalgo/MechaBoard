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
import {
  addDays,
  addMonths,
  type DateProblem,
  dayLabel,
  dayShown,
  firstOfMonth,
  monthGrid,
  monthTitle,
  parseDay,
  realDay,
  WEEKDAYS,
  weekdayIndex,
} from "@/lib/calendar";
import { useFocusHandedOver, useHydrated } from "@/lib/use-hydrated";
import { cn } from "@/lib/utils";
import { fieldClass } from "./field";
import { setNative } from "./native-value";
import { focusNext } from "./select";
import { canPop, follow } from "./top-layer";

// A day: typed, or picked from a month (docs/forms.md, "Dates and times", F2-H2); before the scripts, the browser's own date field.

type Props = Omit<
  ComponentProps<"input">,
  "type" | "min" | "max" | "value" | "defaultValue" | "onChange" | "name"
> & {
  id: string;
  // The YYYY-MM-DD field; what is typed goes as `${name}Text`.
  name: string;
  // Today in Costa Rica, YYYY-MM-DD: marked, and where the calendar opens.
  today: string;
  min?: string;
  max?: string;
  defaultValue?: string;
  // As typed and sent back by the server, when it could not read it.
  defaultText?: string;
  onProblem?: (problem: DateProblem | null) => void;
  onValue?: (day: string) => void;
};

// The calendar's room: seven 44 px days and their gaps, six weeks under the month's name.
const WHOLE = { width: 344, height: 376 };

export function DatePicker({
  id,
  name,
  today,
  min,
  max,
  defaultValue,
  defaultText,
  onProblem,
  onValue,
  className,
  ...props
}: Props) {
  const live = useHydrated();
  const wrap = useRef<HTMLDivElement>(null);
  const day = useRef<HTMLInputElement>(null);
  const text = useRef<HTMLInputElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [layer] = useState(canPop);
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState(defaultValue ?? "");
  const [month, setMonth] = useState(firstOfMonth(chosen || today));
  const [focus, setFocus] = useState<string | null>(null);
  // The keyboard moved inside the month, or it opened: the day takes the focus; a month turned by its button keeps it there.
  const moving = useRef(false);
  const dialog = `${id}-calendar`;
  const words = `${id}-words`;
  const allowed = (d: string) => (!min || d >= min) && (!max || d <= max);
  const clamp = (d: string) =>
    min && d < min ? min : max && d > max ? max : d;

  useLayoutEffect(() => {
    // Picked in the browser's own field before the scripts arrived: read before it turns hidden, so the typed field and its form know it.
    const kept = day.current?.value ?? "";
    if (kept && kept !== chosen) {
      setChosen(kept);
      onValue?.(kept);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, as the scripts take the page over
  }, []);
  const dayRef = useFocusHandedOver(live, day, text);

  useEffect(() => {
    if (!open || !focus || !moving.current) return;
    moving.current = false;
    grid.current
      ?.querySelector<HTMLButtonElement>(`[data-day="${focus}"]`)
      ?.focus({ preventScroll: layer });
  }, [open, focus, month, layer]);

  // In the top layer as the Select's list, whole where it shows; else below the field, brought into view.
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
    return follow(el, WHOLE);
  }, [open, layer]);

  const choose = (d: string) => {
    setChosen(d);
    onValue?.(d);
    if (day.current) setNative(day.current, d);
  };
  const problemOf = (d: string): DateProblem | null =>
    min && d < min ? "early" : max && d > max ? "late" : null;
  const show = () => {
    const start = clamp(chosen && allowed(chosen) ? chosen : today);
    setMonth(firstOfMonth(start));
    setFocus(start);
    moving.current = true;
    setOpen(true);
  };
  const hide = (back: boolean) => {
    setOpen(false);
    setFocus(null);
    if (back) text.current?.focus();
  };
  const pick = (d: string) => {
    if (text.current) setNative(text.current, dayShown(d));
    choose(d);
    onProblem?.(null);
    hide(false);
    if (wrap.current) focusNext(wrap.current);
  };
  const go = (d: string) => {
    const to = clamp(d);
    setMonth(firstOfMonth(to));
    setFocus(to);
    moving.current = true;
  };
  const onGridKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!focus) return;
    const weekday = weekdayIndex(focus);
    const step: Record<string, () => string> = {
      ArrowLeft: () => addDays(focus, -1),
      ArrowRight: () => addDays(focus, 1),
      ArrowUp: () => addDays(focus, -7),
      ArrowDown: () => addDays(focus, 7),
      PageUp: () => addMonths(focus, e.shiftKey ? -12 : -1),
      PageDown: () => addMonths(focus, e.shiftKey ? 12 : 1),
      Home: () => addDays(focus, -weekday),
      End: () => addDays(focus, 6 - weekday),
    };
    if (!(e.key in step)) return;
    e.preventDefault();
    go(step[e.key]());
  };
  const first = min ? firstOfMonth(min) : null;
  const last = max ? firstOfMonth(max) : null;
  const turn = (by: number) => {
    const to = addMonths(month, by);
    setMonth(to);
    setFocus(
      monthGrid(to)
        .flat()
        .find((d) => d && allowed(d)) ?? null,
    );
    // Its button about to be disabled: the focus goes to the month's days, not lost.
    moving.current = to === first || to === last;
  };
  const shownText = defaultText ?? (chosen ? dayShown(chosen) : "");
  const describedBy =
    [props["aria-describedby"], live && chosen && realDay(chosen) && words]
      .filter(Boolean)
      .join(" ") || undefined;

  return (
    <div className="grid gap-1.5">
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
          ref={dayRef}
          id={live ? undefined : id}
          name={name}
          // The browser's own field before the scripts; after, the day the calendar or the typing chose, kept.
          type={live ? "hidden" : "date"}
          min={min}
          max={max}
          // A hidden field's value is its default: React writes it on each render, so it follows the day chosen (docs/forms.md).
          defaultValue={chosen}
          {...(live ? {} : props)}
          className={cn(fieldClass, "min-h-13 numeric", className)}
        />
        {live && (
          <>
            <input
              {...props}
              ref={text}
              id={id}
              name={`${name}Text`}
              type="text"
              inputMode="numeric"
              autoComplete="off"
              placeholder="dd/mm/aaaa"
              maxLength={10}
              defaultValue={shownText}
              aria-describedby={describedBy}
              onInput={(e) => {
                const r = parseDay(e.currentTarget.value, today);
                choose(r && "day" in r ? r.day : "");
                onProblem?.(null);
              }}
              onBlur={(e) => {
                const r = parseDay(e.currentTarget.value, today);
                if (!r) return onProblem?.(null);
                if ("code" in r) return onProblem?.("format");
                if (e.currentTarget.value !== dayShown(r.day))
                  e.currentTarget.value = dayShown(r.day);
                onProblem?.(problemOf(r.day));
              }}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown" && e.altKey) {
                  e.preventDefault();
                  show();
                }
              }}
              className={cn(fieldClass, "min-h-13 pr-14 numeric", className)}
            />
            <button
              type="button"
              aria-label="Elegir en el calendario"
              aria-haspopup="dialog"
              aria-expanded={open}
              aria-controls={dialog}
              disabled={props.disabled}
              // Safari focuses no tapped button: the press would blur the open calendar and close it first.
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
              aria-label="Elegir la fecha"
              popover={layer ? "manual" : undefined}
              hidden={layer ? undefined : !open}
              onMouseDown={(e) => e.preventDefault()}
              className={cn(
                "max-w-sm rounded-control border-2 border-border-strong bg-surface-raised p-2 text-ink shadow-lifted",
                layer
                  ? "fixed inset-auto m-0 overflow-y-auto overscroll-contain"
                  : "absolute top-full left-0 z-popover mt-1 w-86",
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  aria-label="Mes anterior"
                  disabled={!!first && month <= first}
                  onClick={() => turn(-1)}
                  className="grid size-tap cursor-pointer place-items-center rounded-pill hover:bg-surface-sunken focus-visible:outline-3 focus-visible:outline-focus disabled:cursor-not-allowed disabled:text-ink-muted"
                >
                  <CaretLeft
                    aria-hidden="true"
                    weight="bold"
                    className="size-5"
                  />
                </button>
                <p aria-live="polite" className="font-bold">
                  {monthTitle(month)}
                </p>
                <button
                  type="button"
                  aria-label="Mes siguiente"
                  disabled={!!last && month >= last}
                  onClick={() => turn(1)}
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
                aria-hidden="true"
                className="mt-1 grid grid-cols-7 gap-0.5 text-center text-app-meta font-bold text-ink-muted"
              >
                {WEEKDAYS.map((w) => (
                  <span key={w.short}>{w.short}</span>
                ))}
              </div>
              <div
                ref={grid}
                role="group"
                aria-label={monthTitle(month)}
                onKeyDown={onGridKey}
                className="mt-1 grid grid-cols-7 gap-0.5"
              >
                {monthGrid(month)
                  .flat()
                  .map((d, i) =>
                    // Another month's day: blank space, nothing to name.
                    d === null ? (
                      <span key={`blank-${i}`} aria-hidden="true" />
                    ) : (
                      <button
                        key={d}
                        type="button"
                        data-day={d}
                        tabIndex={d === focus ? 0 : -1}
                        disabled={!allowed(d)}
                        aria-pressed={d === chosen}
                        aria-current={d === today ? "date" : undefined}
                        aria-label={`${dayLabel(d)}${d === today ? ", hoy" : ""}`}
                        onClick={() => pick(d)}
                        onFocus={() => setFocus(d)}
                        className={cn(
                          "relative grid min-h-tap cursor-pointer place-items-center rounded-[0.625rem] numeric text-app-field hover:bg-surface-sunken focus-visible:outline-3 focus-visible:outline-offset-[-3px] focus-visible:outline-focus disabled:cursor-not-allowed disabled:text-ink-placeholder disabled:hover:bg-transparent",
                          d === today && "font-extrabold",
                          d === chosen &&
                            "bg-surface-inverse font-bold text-ink-inverse hover:bg-surface-inverse-hover",
                        )}
                      >
                        {Number(d.slice(8))}
                        {/* Today: the vermilion bar of what is current, as under the code box being typed. */}
                        {d === today && (
                          <span
                            aria-hidden="true"
                            className="absolute inset-x-3 bottom-1.5 h-0.75 rounded-pill bg-accent"
                          />
                        )}
                      </button>
                    ),
                  )}
              </div>
            </div>
          </>
        )}
      </div>
      {/* Its room is kept before the scripts: the browser's own field, changed, would leave the words behind. */}
      {chosen && realDay(chosen) && (
        <p
          id={words}
          className={cn(
            "text-app-meta text-ink-muted first-letter:uppercase",
            !live && "invisible noscript:hidden",
          )}
        >
          {dayLabel(chosen)}
        </p>
      )}
    </div>
  );
}
