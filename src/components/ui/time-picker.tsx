"use client";

import { Clock } from "@phosphor-icons/react/dist/ssr";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type KeyboardEvent,
} from "react";
import {
  crTime,
  fromParts,
  type Half,
  HOUR,
  parseTime,
  timeParts,
  timeShown,
  type TimeProblem,
} from "@/lib/time-of-day";
import { useFocusHandedOver, useHydrated } from "@/lib/use-hydrated";
import { cn } from "@/lib/utils";
import { buttonVariants } from "./button";
import { fieldClass } from "./field";
import { setNative } from "./native-value";
import { focusNext } from "./select";
import { canPop, follow } from "./top-layer";

// A time: typed, or picked as hour, minutes by 15 and a. m. or p. m. (docs/forms.md, "Dates and times", F2-H2); before the scripts, the browser's own time field.

type Props = Omit<
  ComponentProps<"input">,
  "type" | "min" | "max" | "value" | "defaultValue" | "onChange" | "name"
> & {
  id: string;
  // The HH:MM field; what is typed goes as `${name}Text`.
  name: string;
  defaultValue?: string;
  // As typed and sent back by the server, when it could not read it.
  defaultText?: string;
  // The day chosen is today in Costa Rica: a time already past can't be chosen.
  today?: boolean;
  onProblem?: (problem: TimeProblem | null) => void;
};

const HOURS = Array.from({ length: 12 }, (_, i) => i + 1);
const MINUTES = [0, 15, 30, 45];
const HALVES: { value: Half; label: string }[] = [
  { value: "am", label: "a. m." },
  { value: "pm", label: "p. m." },
];
// Six hours across, the minutes, a. m. or p. m. and «Listo» under them.
const WHOLE = { width: 312, height: 360 };

type Parts = { hour: number | null; minute: number; half: Half | null };

const cell =
  "min-h-tap cursor-pointer rounded-[0.625rem] numeric text-app-field hover:bg-surface-sunken focus-visible:outline-3 focus-visible:outline-offset-[-3px] focus-visible:outline-focus disabled:cursor-not-allowed disabled:text-ink-placeholder disabled:hover:bg-transparent aria-pressed:bg-surface-inverse aria-pressed:font-bold aria-pressed:text-ink-inverse aria-pressed:hover:bg-surface-inverse-hover";

// Arrows move within a group, as within the year picker's grid.
function onGroupKey(e: KeyboardEvent<HTMLDivElement>) {
  const step = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[
    e.key
  ];
  if (!step && e.key !== "Home" && e.key !== "End") return;
  const all = [
    ...e.currentTarget.querySelectorAll<HTMLButtonElement>("button"),
  ].filter((b) => !b.disabled);
  const at = all.indexOf(e.target as HTMLButtonElement);
  const to =
    e.key === "Home"
      ? 0
      : e.key === "End"
        ? all.length - 1
        : Math.min(Math.max(at + (step ?? 0), 0), all.length - 1);
  e.preventDefault();
  all[to]?.focus();
}

export function TimePicker({
  id,
  name,
  defaultValue,
  defaultText,
  today = false,
  onProblem,
  className,
  ...props
}: Props) {
  const live = useHydrated();
  const wrap = useRef<HTMLDivElement>(null);
  const time = useRef<HTMLInputElement>(null);
  const text = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [layer] = useState(canPop);
  const [open, setOpen] = useState(false);
  // The time the form sends: the clock's or the typing's.
  const [chosen, setChosen] = useState(defaultValue ?? "");
  const [parts, setParts] = useState<Parts>({
    hour: null,
    minute: 0,
    half: null,
  });
  // The earliest time allowed while the picker is open: Costa Rica's now when the day is today.
  const [earliest, setEarliest] = useState<string | null>(null);
  const dialog = `${id}-clock`;
  const problemOf = (value: string): TimeProblem | null =>
    today && value <= crTime(new Date()) ? "early" : null;

  useLayoutEffect(() => {
    // Typed in the browser's own field before the scripts arrived: read before it turns hidden, so the typed field shows it.
    const kept = time.current?.value ?? "";
    if (kept && kept !== chosen) setChosen(kept);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, as the scripts take the page over
  }, []);
  const timeRef = useFocusHandedOver(live, time, text);
  // The time the form sends, in the hidden field and in the state that redraws it.
  const send = (value: string) => {
    setChosen(value);
    if (time.current) setNative(time.current, value);
  };

  useEffect(() => {
    // The day became today, or stopped being it: a time already chosen is said past, or no longer.
    const value = time.current?.value ?? "";
    if (live && HOUR.test(value)) onProblem?.(problemOf(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- when the day changes, not on each answer
  }, [today, live]);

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

  useEffect(() => {
    if (!open) return;
    box.current
      ?.querySelector<HTMLButtonElement>("button[tabindex='0']:not(:disabled)")
      ?.focus({ preventScroll: layer });
  }, [open, layer]);

  const ahead = (hour: number, minute: number, half: Half) =>
    !earliest || fromParts(hour, minute, half) > earliest;
  const halvesOf = (half: Half | null): Half[] =>
    half ? [half] : ["am", "pm"];
  const canHour = (h: number) =>
    halvesOf(parts.half).some((x) => MINUTES.some((m) => ahead(h, m, x)));
  const canHalf = (x: Half) =>
    (parts.hour ? [parts.hour] : HOURS).some((h) =>
      MINUTES.some((m) => ahead(h, m, x)),
    );
  const canMinute = (m: number) =>
    parts.hour === null ||
    halvesOf(parts.half).some((x) => ahead(parts.hour!, m, x));

  const show = () => {
    const value = time.current?.value ?? "";
    setParts(
      HOUR.test(value)
        ? timeParts(value)
        : { hour: null, minute: 0, half: null },
    );
    setEarliest(today ? crTime(new Date()) : null);
    setOpen(true);
  };
  const hide = (back: boolean) => {
    setOpen(false);
    if (back) text.current?.focus();
  };
  // A choice that lands on a time already past moves the minutes to the first one still ahead.
  const choose = (next: Partial<Parts>) => {
    const p = { ...parts, ...next };
    if (p.hour && p.half && !ahead(p.hour, p.minute, p.half))
      p.minute = MINUTES.find((m) => ahead(p.hour!, m, p.half!)) ?? p.minute;
    setParts(p);
    if (!p.hour || !p.half) return;
    const value = fromParts(p.hour, p.minute, p.half);
    if (text.current) setNative(text.current, timeShown(value));
    send(value);
    onProblem?.(null);
  };
  const done = () => {
    hide(false);
    if (wrap.current) focusNext(wrap.current);
  };
  // Each group's one stop for Tab: its chosen button, else its first one open.
  const stop = <T,>(values: T[], chosen: T | null, can: (v: T) => boolean) =>
    chosen !== null && values.includes(chosen) && can(chosen)
      ? chosen
      : values.find(can);

  const hourStop = stop(HOURS, parts.hour, canHour);
  const minuteStop = stop(MINUTES, parts.minute, canMinute);
  const halfStop = stop<Half>(["am", "pm"], parts.half, canHalf);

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
        ref={timeRef}
        id={live ? undefined : id}
        name={name}
        // The browser's own field before the scripts; after, the time the clock or the typing chose, kept.
        type={live ? "hidden" : "time"}
        // A hidden field's value is its default: React writes it on each render, so it follows the time chosen (docs/forms.md).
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
            autoComplete="off"
            placeholder="Ej.: 4:30 p. m."
            maxLength={12}
            defaultValue={defaultText ?? (chosen ? timeShown(chosen) : "")}
            onInput={(e) => {
              const r = parseTime(e.currentTarget.value);
              send(r && "time" in r ? r.time : "");
              onProblem?.(null);
            }}
            onBlur={(e) => {
              const r = parseTime(e.currentTarget.value);
              if (!r) return onProblem?.(null);
              if ("code" in r)
                return onProblem?.(r.code === "time.ampm" ? "ampm" : "format");
              e.currentTarget.value = timeShown(r.time);
              onProblem?.(problemOf(r.time));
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
            aria-label="Elegir en el reloj"
            aria-haspopup="dialog"
            aria-expanded={open}
            aria-controls={dialog}
            disabled={props.disabled}
            // Safari focuses no tapped button: the press would blur the open clock and close it first.
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => (open ? hide(true) : show())}
            className="absolute top-1/2 right-1 grid size-tap -translate-y-1/2 cursor-pointer place-items-center rounded-[0.625rem] text-ink hover:bg-surface-sunken focus-visible:outline-3 focus-visible:outline-offset-[-3px] focus-visible:outline-focus disabled:cursor-not-allowed disabled:text-ink-muted"
          >
            <Clock aria-hidden="true" weight="bold" className="size-6" />
          </button>
          <div
            ref={box}
            id={dialog}
            role="dialog"
            aria-label="Elegir la hora"
            popover={layer ? "manual" : undefined}
            hidden={layer ? undefined : !open}
            onMouseDown={(e) => e.preventDefault()}
            // No display of its own: a closed popover is hidden by the browser's, which a class would override.
            className={cn(
              "max-w-sm rounded-control border-2 border-border-strong bg-surface-raised p-3 text-ink shadow-lifted",
              layer
                ? "fixed inset-auto m-0 overflow-y-auto overscroll-contain"
                : "absolute top-full left-0 z-popover mt-1 w-78",
            )}
          >
            <div className="grid gap-3">
              <div className="grid gap-1.5">
                <p id={`${id}-hours`} className="text-app-label font-bold">
                  Hora
                </p>
                <div
                  role="group"
                  aria-labelledby={`${id}-hours`}
                  onKeyDown={onGroupKey}
                  className="grid grid-cols-6 gap-1"
                >
                  {HOURS.map((h) => (
                    <button
                      key={h}
                      type="button"
                      tabIndex={h === hourStop ? 0 : -1}
                      disabled={!canHour(h)}
                      aria-pressed={h === parts.hour}
                      onClick={() => choose({ hour: h })}
                      className={cell}
                    >
                      {h}
                    </button>
                  ))}
                </div>
              </div>
              <div className="grid gap-1.5">
                <p id={`${id}-minutes`} className="text-app-label font-bold">
                  Minutos
                </p>
                <div
                  role="group"
                  aria-labelledby={`${id}-minutes`}
                  onKeyDown={onGroupKey}
                  className="grid grid-cols-4 gap-1"
                >
                  {MINUTES.map((m) => (
                    <button
                      key={m}
                      type="button"
                      tabIndex={m === minuteStop ? 0 : -1}
                      disabled={!canMinute(m)}
                      aria-pressed={m === parts.minute}
                      onClick={() => choose({ minute: m })}
                      className={cell}
                    >
                      {String(m).padStart(2, "0")}
                    </button>
                  ))}
                </div>
              </div>
              <div
                role="group"
                aria-label="a. m. o p. m."
                onKeyDown={onGroupKey}
                className="grid grid-cols-2 gap-1"
              >
                {HALVES.map((x) => (
                  <button
                    key={x.value}
                    type="button"
                    tabIndex={x.value === halfStop ? 0 : -1}
                    disabled={!canHalf(x.value)}
                    aria-pressed={x.value === parts.half}
                    onClick={() => choose({ half: x.value })}
                    className={cell}
                  >
                    {x.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={done}
                className={buttonVariants({
                  variant: "ink",
                  size: "sm",
                  className: "w-full",
                })}
              >
                Listo
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
