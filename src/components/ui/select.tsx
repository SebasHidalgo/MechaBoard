"use client";

import { CaretDown, X } from "@phosphor-icons/react/dist/ssr";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FocusEvent,
  type KeyboardEvent,
} from "react";
import {
  useFocusHandedOver,
  useFocusTakenOver,
  useHydrated,
} from "@/lib/use-hydrated";
import { cn } from "@/lib/utils";
import { fold } from "@/lib/vehicle-form";
import { fieldClass, selectClass } from "./field";
import { setNative } from "./native-value";
import { canPop, follow } from "./top-layer";

// One select for every form (docs/forms.md, "One select"): a native one before the scripts, our own after.

export type SelectOption = {
  value: string;
  label: string;
  // Its group's name: a header in the list, an optgroup before the scripts.
  group?: string;
  // Muted words after the name («sedán o hatchback»).
  note?: string;
  // A colour shown beside the name, as a CSS value (a token).
  swatch?: string | null;
};

type Common = {
  id: string;
  // The visible label's id: it names the list too; without one, `aria-label` does.
  labelId?: string;
  // None where a value is always held (the rows per page): no empty option then.
  placeholder?: string;
  // Why it waits for another field: its placeholder while disabled, once the scripts run.
  waits?: string | false;
  disabled?: boolean;
  clearable?: boolean;
  required?: boolean;
  invalid?: boolean;
  describedBy?: string;
  className?: string;
  // A choice moves the focus to the next field; off where a choice leaves the page.
  advance?: boolean;
};

type Listed = Common & {
  name?: string;
  options: readonly SelectOption[];
  // Controlled when given; the native select still holds the value for the form.
  value?: string;
  defaultValue?: string;
  // `adopted`: chosen before the scripts arrived, heard as React takes the page over.
  onValue?: (value: string, adopted?: boolean) => void;
  // A field that filters as one types: the default past ten options.
  search?: boolean;
  // The groups shown on opening; the rest wait behind `more`.
  shown?: readonly string[];
  more?: string;
  "aria-label"?: string;
};

type Free = Common & {
  name: string;
  // What the list offers now.
  options: readonly string[];
  // The free-text option's words for what was typed when it is no option; null offers none.
  free: (typed: string) => string | null;
  value: string;
  onValue: (value: string, picked: boolean) => void;
  onBlur?: (e: FocusEvent<HTMLInputElement>) => void;
  maxLength?: number;
  // The page's list before the scripts, in a native select (F2-H).
  fallback?: readonly string[];
  // Before the scripts the select's first option says `empty`, its last is «Otra» (`value`, `label`), and that one's words go in a field of their own (`name`, labelled `field`, described by `hint` alone).
  native: {
    empty: string;
    value: string;
    label: string;
    name: string;
    field: string;
    hint?: string;
  };
  // The first `count` options under their own header, the rest under `rest`, while nothing is typed.
  lead?: { count: number; label: string; rest: string };
};

type Item = SelectOption & { more?: true; free?: true };

const SEARCH_PAST = 10;
const TYPEAHEAD_MS = 600;

// Starting with what was typed first, then containing it; everything when nothing was typed.
function matching<T extends { label: string }>(
  items: readonly T[],
  typed: string,
) {
  const q = fold(typed);
  if (!q) return [...items];
  const starts = items.filter((o) => fold(o.label).startsWith(q));
  const inside = items.filter(
    (o) => !fold(o.label).startsWith(q) && fold(o.label).includes(q),
  );
  return [...starts, ...inside];
}

// As Tab does: a radio group is entered at its checked option.
const skippedRadio = (el: HTMLElement) =>
  el instanceof HTMLInputElement &&
  el.type === "radio" &&
  !el.checked &&
  !!el.form?.querySelector(`input[type=radio][name="${el.name}"]:checked`);

// The form's next field after this select, in the page's order.
export function focusNext(from: HTMLElement, options?: FocusOptions) {
  const scope = from.closest("form") ?? document.body;
  const all = [
    ...scope.querySelectorAll<HTMLElement>(
      "input, select, textarea, button, a[href], [tabindex]",
    ),
  ].filter(
    (el) =>
      el.tabIndex >= 0 &&
      !el.matches(":disabled, [type=hidden], [inert] *, [aria-hidden=true]") &&
      el.getClientRects().length > 0 &&
      !skippedRadio(el),
  );
  const last = all.findLastIndex((el) => from.contains(el));
  all[last + 1]?.focus(options);
}

// Once the list is gone; a busy phone draws that frame late, and a person already in another field, or who scrolled this one away, is left there; one who scrolled at all keeps the page where they put it.
function focusNextSoon(from: HTMLElement) {
  const was = from.getBoundingClientRect().top;
  requestAnimationFrame(() => {
    const now = document.activeElement;
    if (now && now !== document.body && !from.contains(now)) return;
    const { top, bottom } = from.getBoundingClientRect();
    if (bottom < 0 || top > innerHeight) return;
    focusNext(from, { preventScroll: top !== was });
  });
}

// The groups in the order given; the ones past `shown` only once opened up.
function arrange(
  options: readonly SelectOption[],
  shown: readonly string[] | undefined,
  more: string | undefined,
  all: boolean,
): Item[] {
  if (!shown || !more || all) return [...options];
  const open = options.filter((o) => o.group && shown.includes(o.group));
  const hidden = options.length - open.length;
  return [
    ...open,
    ...(hidden > 0 ? [{ value: "", label: more, more: true as const }] : []),
  ];
}

function Swatch({ color }: { color: string | null | undefined }) {
  if (color === undefined) return null;
  return (
    <span
      aria-hidden="true"
      className={cn(
        "size-5 shrink-0 rounded-pill border-[1.5px] border-border-strong",
        color === null && "border-dashed border-border-field",
      )}
      style={color ? { background: color } : undefined}
    />
  );
}

// `line`: on one line, cut short, as in the field itself.
function Label({
  item,
  strong,
  line,
}: {
  item: Item;
  strong?: boolean;
  line?: boolean;
}) {
  return (
    <>
      <Swatch color={item.swatch} />
      <span
        className={cn("min-w-0", strong && "font-semibold", line && "truncate")}
      >
        {item.label}
        {item.note && <span className="text-ink-muted"> ({item.note})</span>}
      </span>
    </>
  );
}

// The open list: its options under their groups' headers, the active one sunken.
function List({
  id,
  labelId,
  label,
  items,
  active,
  chosen,
  open,
  onPick,
}: {
  id: string;
  labelId?: string;
  label?: string;
  items: Item[];
  active: number;
  chosen?: string;
  open: boolean;
  onPick: (i: number) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const shown = open && items.length > 0;
  const [layer] = useState(canPop);
  // The active option in view, by the list's own scroll: scrollIntoView would also scroll a box that clips the field.
  useEffect(() => {
    const list = ref.current;
    if (!shown || active < 0 || !list) return;
    const o = list.querySelector<HTMLElement>(
      `#${CSS.escape(`${id}-${active}`)}`,
    );
    if (!o) return;
    const top =
      o.getBoundingClientRect().top - list.getBoundingClientRect().top;
    if (top < 0) list.scrollTop += top;
    else if (top + o.offsetHeight > list.clientHeight)
      list.scrollTop += top + o.offsetHeight - list.clientHeight;
  }, [shown, active, id]);
  useLayoutEffect(() => {
    const list = ref.current;
    if (!list) return;
    // No top layer (an old browser): below the field, brought into view.
    if (!layer) {
      if (shown) list.scrollIntoView({ block: "nearest" });
      return;
    }
    if (!shown) {
      if (list.matches(":popover-open")) list.hidePopover();
      return;
    }
    if (!list.matches(":popover-open")) list.showPopover();
    return follow(list);
  }, [shown, layer, items.length]);

  const blocks: { group?: string; at: number[] }[] = [];
  items.forEach((item, i) => {
    const group = item.more || item.free ? undefined : item.group;
    const last = blocks.at(-1);
    if (last && last.group === group) last.at.push(i);
    else blocks.push({ group, at: [i] });
  });
  const option = (i: number) => {
    const item = items[i];
    const selected = !item.more && !item.free && item.value === chosen;
    return (
      <div
        key={`${i}:${item.value}:${item.label}`}
        id={`${id}-${i}`}
        role="option"
        aria-selected={selected}
        data-active={i === active || undefined}
        // The field keeps the focus: a tap on an option is not a blur.
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => onPick(i)}
        className={cn(
          "flex min-h-tap cursor-pointer items-center gap-2.5 rounded-[0.625rem] px-3 py-2 text-app-field",
          "data-active:bg-surface-sunken",
          selected && "font-bold",
          item.more && "font-semibold underline underline-offset-4",
        )}
      >
        <Label item={item} strong={item.free} />
        {item.more && (
          <CaretDown aria-hidden="true" weight="bold" className="size-4" />
        )}
      </div>
    );
  };
  return (
    <div
      ref={ref}
      id={id}
      role="listbox"
      aria-labelledby={labelId}
      aria-label={labelId ? undefined : label}
      popover={layer ? "manual" : undefined}
      hidden={layer ? undefined : !shown}
      className={cn(
        "max-h-80 overflow-y-auto overscroll-contain rounded-control border-2 border-border-strong bg-surface-raised p-1 text-ink shadow-lifted",
        layer
          ? "fixed inset-auto m-0"
          : "absolute inset-x-0 top-full z-popover mt-1",
      )}
    >
      {blocks.map((b, n) =>
        b.group ? (
          <div
            key={`${n}:${b.group}`}
            role="group"
            aria-labelledby={`${id}-g${n}`}
          >
            <div
              id={`${id}-g${n}`}
              role="presentation"
              className="px-3 pt-2.5 pb-1 text-app-meta font-bold tracking-wider text-ink-muted uppercase"
            >
              {b.group}
            </div>
            {b.at.map(option)}
          </div>
        ) : (
          b.at.map(option)
        ),
      )}
    </div>
  );
}

function Clear({
  label,
  onClear,
  disabled,
}: {
  label: string;
  onClear: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClear}
      className="absolute top-1/2 right-9 grid size-tap -translate-y-1/2 cursor-pointer place-items-center rounded-pill text-ink-muted hover:text-ink focus-visible:outline-3 focus-visible:outline-offset-[-3px] focus-visible:outline-focus"
    >
      <X aria-hidden="true" weight="bold" className="size-5" />
    </button>
  );
}

const Mark = () => (
  <CaretDown
    aria-hidden="true"
    weight="bold"
    className="pointer-events-none absolute top-1/2 right-2.5 size-5 -translate-y-1/2"
  />
);

export function Select(props: Listed): React.JSX.Element;
export function Select(props: Free): React.JSX.Element;
export function Select(props: Listed | Free) {
  return "free" in props ? (
    <FreeSelect {...props} />
  ) : (
    <ListedSelect {...props} />
  );
}

function ListedSelect({
  id,
  name,
  labelId,
  placeholder,
  waits,
  disabled,
  clearable,
  required,
  invalid,
  describedBy,
  className,
  advance = true,
  options,
  value,
  defaultValue = "",
  onValue,
  search,
  shown,
  more,
  "aria-label": ariaLabel,
}: Listed) {
  const live = useHydrated();
  const list = `${id}-list`;
  const wrap = useRef<HTMLDivElement>(null);
  const native = useRef<HTMLSelectElement>(null);
  const trigger = useRef<HTMLButtonElement & HTMLInputElement>(null);
  const [current, setCurrent] = useState(value ?? defaultValue);
  const [open, setOpen] = useState(false);
  const [all, setAll] = useState(false);
  const [active, setActive] = useState(-1);
  const [typed, setTyped] = useState<string | null>(null);
  const ahead = useRef({ text: "", at: 0 });
  const searching = search ?? options.length > SEARCH_PAST;
  const off = !!disabled || (live && !!waits);
  const chosen = options.find((o) => o.value === current);

  // Chosen before the scripts arrived: it wins over the page's value, and the page hears it as React takes over.
  const heard = useRef(onValue);
  useLayoutEffect(() => {
    heard.current = onValue;
  });
  const rendered = useRef(value ?? defaultValue);
  useLayoutEffect(() => {
    const el = native.current;
    if (el && el.value !== rendered.current) {
      setCurrent(el.value);
      heard.current?.(el.value, true);
    }
  }, []);

  // A value the page changes later (a dependent field cleared, a plate's type): the native select takes it.
  const given = useRef(value);
  useEffect(() => {
    const el = native.current;
    if (!el) return;
    if (value !== undefined && value !== given.current && el.value !== value)
      Object.getOwnPropertyDescriptor(
        HTMLSelectElement.prototype,
        "value",
      )?.set?.call(el, value);
    given.current = value;
    setCurrent(el.value);
  }, [value, live, options]);

  const nativeRef = useFocusHandedOver(live, native, trigger);

  // A tap outside closes it: Safari never focuses a tapped button, so no blur comes.
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!wrap.current?.contains(e.target as Node)) {
        setOpen(false);
        setActive(-1);
        setTyped(null);
        setAll(false);
      }
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);

  const items: Item[] =
    typed !== null && typed.trim()
      ? matching(options, typed)
      : arrange(options, shown, more, all || typed !== null);
  const at = active < items.length ? active : -1;

  const close = () => {
    setOpen(false);
    setActive(-1);
    setTyped(null);
    setAll(false);
  };
  const openAt = (i: number) => {
    setOpen(true);
    setActive(i);
  };
  const indexOfCurrent = () =>
    items.findIndex((o) => !o.more && o.value === current);
  // On the choice, the list opened up when it is one of «Más tipos».
  const openOnCurrent = (otherwise: number) => {
    const i = indexOfCurrent();
    const every = arrange(options, shown, more, true);
    const hidden = every.findIndex((o) => o.value === current);
    if (i < 0 && current && hidden >= 0) {
      setAll(true);
      openAt(hidden);
    } else openAt(i >= 0 ? i : otherwise);
  };
  const pick = (i: number) => {
    const item = items[i];
    if (!item) return;
    if (item.more) {
      const firstHidden = arrange(options, shown, more, true).findIndex(
        (o) => !items.some((s) => !s.more && s.value === o.value),
      );
      setAll(true);
      setActive(firstHidden);
      return;
    }
    const el = native.current;
    close();
    if (el) setNative(el, item.value);
    if (advance && wrap.current) focusNextSoon(wrap.current);
  };
  const clear = () => {
    const el = native.current;
    close();
    if (el) setNative(el, "");
    trigger.current?.focus();
  };

  // A letter goes to the next option starting so, again and again; letters typed quickly, to the first that starts with them.
  const typeAhead = (key: string) => {
    const now = Date.now();
    const text =
      (now - ahead.current.at < TYPEAHEAD_MS ? ahead.current.text : "") + key;
    ahead.current = { text, at: now };
    const every = arrange(options, shown, more, true);
    const one = [...text].every((c) => c === text[0]);
    const look = fold(one ? text[0] : text);
    const on = items[at]?.more ? undefined : items[at]?.value;
    const from = every.findIndex((o) => o.value === (on ?? current));
    const start = one ? from + 1 : Math.max(from, 0);
    const hit = [...every.slice(start), ...every.slice(0, start)].find((o) =>
      fold(o.label).startsWith(look),
    );
    if (!hit) return;
    const inShown = items.findIndex((o) => !o.more && o.value === hit.value);
    if (inShown >= 0) openAt(inShown);
    else {
      setAll(true);
      openAt(every.findIndex((o) => o.value === hit.value));
    }
  };

  const move = (e: KeyboardEvent, to: number) => {
    e.preventDefault();
    if (!items.length) return;
    openAt(Math.max(0, Math.min(items.length - 1, to)));
  };
  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    const k = e.key;
    if (!open) {
      if (
        k === "ArrowDown" ||
        k === "ArrowUp" ||
        (!searching && (k === "Enter" || k === " "))
      ) {
        e.preventDefault();
        openOnCurrent(k === "ArrowUp" ? items.length - 1 : 0);
      } else if ((k === "Home" || k === "End") && !searching) {
        move(e, k === "Home" ? 0 : items.length - 1);
      } else if (
        (k === "Backspace" || k === "Delete") &&
        !searching &&
        clearable &&
        current
      ) {
        e.preventDefault();
        clear();
      } else if (
        !searching &&
        k.length === 1 &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        k !== " "
      ) {
        typeAhead(k);
      }
      return;
    }
    if (k === "ArrowDown") move(e, e.altKey ? at : at + 1);
    else if (k === "ArrowUp") {
      if (e.altKey && at >= 0) {
        e.preventDefault();
        pick(at);
      } else move(e, at - 1);
    } else if (k === "PageDown") move(e, at + 8);
    else if (k === "PageUp") move(e, at - 8);
    else if ((k === "Home" || k === "End") && !searching)
      move(e, k === "Home" ? 0 : items.length - 1);
    else if (k === "Enter" || (k === " " && !searching)) {
      e.preventDefault();
      if (at >= 0) pick(at);
      else close();
    } else if (k === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close();
    } else if (k === "Tab") close();
    else if (
      !searching &&
      k.length === 1 &&
      !e.ctrlKey &&
      !e.metaKey &&
      !e.altKey
    )
      typeAhead(k);
  };

  const shownText = chosen?.label ?? (off && waits ? waits : placeholder);
  const empty = !chosen;
  const controlClass = cn(
    fieldClass,
    "min-h-13 cursor-pointer text-left",
    clearable && current ? "pr-20" : "pr-10",
    className,
  );

  return (
    <div ref={wrap} className="relative">
      <select
        ref={nativeRef}
        id={live ? undefined : id}
        name={name}
        defaultValue={value ?? defaultValue}
        onChange={(e: ChangeEvent<HTMLSelectElement>) => {
          setCurrent(e.currentTarget.value);
          onValue?.(e.currentTarget.value);
        }}
        required={required}
        disabled={off}
        aria-label={live ? undefined : ariaLabel}
        aria-invalid={live ? undefined : invalid || undefined}
        aria-describedby={live ? undefined : describedBy}
        tabIndex={live ? -1 : undefined}
        aria-hidden={live || undefined}
        // The browser's own "choose one" points here once the scripts run; the first key goes to the real field.
        onFocus={() => {
          if (live) trigger.current?.focus();
        }}
        className={
          live
            ? "pointer-events-none absolute inset-0 size-full opacity-0"
            : cn(selectClass, className)
        }
      >
        {placeholder !== undefined && <option value="">{placeholder}</option>}
        {groupsOf(options).map(([group, os]) =>
          group ? (
            <optgroup key={group} label={group}>
              {os.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.note ? `${o.label} (${o.note})` : o.label}
                </option>
              ))}
            </optgroup>
          ) : (
            os.map((o) => (
              <option key={o.value} value={o.value}>
                {o.note ? `${o.label} (${o.note})` : o.label}
              </option>
            ))
          ),
        )}
      </select>
      {live &&
        (searching ? (
          <input
            ref={trigger}
            id={id}
            role="combobox"
            type="text"
            autoComplete="off"
            spellCheck={false}
            aria-autocomplete="list"
            aria-expanded={open && items.length > 0}
            aria-controls={list}
            aria-activedescendant={
              open && at >= 0 ? `${list}-${at}` : undefined
            }
            aria-label={ariaLabel}
            aria-invalid={invalid || undefined}
            aria-describedby={describedBy}
            aria-required={required || undefined}
            disabled={off}
            placeholder={off && waits ? waits : placeholder}
            value={typed ?? chosen?.label ?? ""}
            onChange={(e) => {
              const text = e.currentTarget.value;
              setTyped(text);
              const found = matching(options, text);
              setOpen(true);
              setActive(text.trim() && found.length ? 0 : -1);
            }}
            onFocus={(e) => e.currentTarget.select()}
            onClick={() => (open ? close() : openOnCurrent(-1))}
            onKeyDown={onKeyDown}
            onBlur={() => {
              if (typed !== null && !typed.trim() && clearable && current) {
                const el = native.current;
                if (el) setNative(el, "");
              }
              close();
            }}
            className={cn(
              controlClass,
              chosen && chosen.swatch !== undefined && "pl-11",
            )}
          />
        ) : (
          <button
            ref={trigger}
            id={id}
            type="button"
            role="combobox"
            aria-haspopup="listbox"
            aria-expanded={open}
            aria-controls={list}
            aria-activedescendant={
              open && at >= 0 ? `${list}-${at}` : undefined
            }
            aria-label={ariaLabel}
            aria-invalid={invalid || undefined}
            aria-describedby={describedBy}
            aria-required={required || undefined}
            disabled={off}
            onClick={(e) => {
              e.currentTarget.focus();
              if (open) close();
              else openOnCurrent(-1);
            }}
            onKeyDown={onKeyDown}
            onBlur={close}
            // As wide as its field, never its text: a long choice is cut short, not the page widened.
            className={cn(
              controlClass,
              "flex items-center gap-2.5 contain-inline-size",
            )}
          >
            {chosen ? (
              <Label item={chosen} line />
            ) : (
              <span className="truncate text-ink-placeholder">{shownText}</span>
            )}
          </button>
        ))}
      {live &&
        searching &&
        chosen &&
        chosen.swatch !== undefined &&
        typed === null && (
          <span className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2">
            <Swatch color={chosen.swatch} />
          </span>
        )}
      {live && clearable && !empty && !off && (
        <Clear label={`Quitar ${chosen?.label ?? ""}`.trim()} onClear={clear} />
      )}
      <Mark />
      {live && (
        <List
          id={list}
          labelId={labelId}
          label={ariaLabel}
          items={items}
          active={at}
          chosen={current}
          open={open}
          onPick={pick}
        />
      )}
    </div>
  );
}

function groupsOf(options: readonly SelectOption[]) {
  const out: [string | undefined, SelectOption[]][] = [];
  for (const o of options) {
    const last = out.at(-1);
    if (last && last[0] === o.group) last[1].push(o);
    else out.push([o.group, [o]]);
  }
  return out;
}

// Make and model: a searchable list that takes free text too (ARIA 1.2 combobox); before the scripts, a native select with «Otra», whose own field takes its place, the list left at its arrow: nothing moves as the scripts arrive.
function FreeSelect({
  id,
  name,
  labelId,
  placeholder,
  waits,
  disabled,
  clearable,
  required,
  invalid,
  describedBy,
  className,
  advance = true,
  options,
  free,
  value,
  onValue,
  onBlur,
  maxLength,
  fallback,
  native,
  lead,
}: Free) {
  const live = useHydrated();
  const list = `${id}-list`;
  const wrap = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const own = useFocusTakenOver(live, field);
  // Chosen or written before the scripts arrived: the page hears it as React takes over.
  const heard = useRef(onValue);
  useLayoutEffect(() => {
    heard.current = onValue;
  });
  const rendered = useRef(value);
  useLayoutEffect(() => {
    const el = wrap.current?.querySelector("select");
    if (!el) return;
    const now =
      el.value === native.value
        ? (wrap.current?.querySelector("input")?.value ?? "")
        : el.value;
    if (now !== rendered.current) heard.current(now, true);
  }, [native.value]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const picking = useRef(false);
  const off = !!disabled || (live && !!waits);

  const typed = value.trim();
  const grouped = !!lead?.count && !typed;
  const shown = matching(
    options.map((o, i) => ({
      value: o,
      label: o,
      ...(grouped && { group: i < lead.count ? lead.label : lead.rest }),
    })),
    value,
  );
  const other = typed ? free(typed) : null;
  const items: Item[] = [
    ...shown,
    ...(other ? [{ label: other, value: typed, free: true as const }] : []),
  ];
  const at = active < items.length ? active : -1;

  const close = () => {
    setOpen(false);
    setActive(-1);
  };
  const choose = (i: number) => {
    const item = items[i];
    if (!item) return;
    close();
    put(item.value);
    if (advance && wrap.current) focusNextSoon(wrap.current);
  };
  // Through the field itself, so the form hears it as a change (KeptForm, useFieldErrors).
  const put = (v: string) => {
    const el = field.current;
    if (!el) return;
    picking.current = true;
    if (!setNative(el, v)) onValue(v, true);
    picking.current = false;
  };
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) {
        setOpen(true);
        setActive(e.key === "ArrowDown" ? 0 : items.length - 1);
        return;
      }
      const step = e.key === "ArrowDown" ? 1 : -1;
      setActive((a) => Math.max(0, Math.min(items.length - 1, a + step)));
    } else if (e.key === "Enter" && open && at >= 0) {
      e.preventDefault();
      choose(at);
    } else if (e.key === "Escape" && open) {
      e.preventDefault();
      e.stopPropagation();
      close();
    }
  };

  if (!live) {
    const choices = fallback ?? options;
    const listed = choices.find((o) => fold(o) === fold(value));
    const chosen = listed ?? (value.trim() ? native.value : "");
    return (
      <div ref={wrap} className="group/free relative">
        <select
          ref={own}
          id={id}
          name={name}
          defaultValue={chosen}
          required={required}
          disabled={disabled}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          className={cn(
            selectClass,
            "has-[[data-other]:checked]:absolute has-[[data-other]:checked]:inset-y-0 has-[[data-other]:checked]:right-0 has-[[data-other]:checked]:w-12 has-[[data-other]:checked]:border-transparent has-[[data-other]:checked]:bg-transparent has-[[data-other]:checked]:text-transparent [&_optgroup]:text-ink [&_option]:text-ink",
            className,
          )}
        >
          <option value="">{native.empty}</option>
          {lead?.count ? (
            <>
              <optgroup label={lead.label}>
                {choices.slice(0, lead.count).map((o) => (
                  <option key={o} value={o}>
                    {o}
                  </option>
                ))}
              </optgroup>
              <optgroup label={lead.rest}>
                {choices.slice(lead.count).map((o) => (
                  <option key={o} value={o}>
                    {o}
                  </option>
                ))}
              </optgroup>
            </>
          ) : (
            choices.map((o) => (
              <option key={o} value={o}>
                {o}
              </option>
            ))
          )}
          <option value={native.value} data-other="">
            {native.label}
          </option>
        </select>
        {/* Shown with «Otra» chosen, by CSS. */}
        <div className="hidden group-has-[option[data-other]:checked]/free:block">
          <label htmlFor={`${id}-other`} className="sr-only">
            {native.field}
          </label>
          <input
            ref={own}
            id={`${id}-other`}
            name={native.name}
            type="text"
            defaultValue={chosen === native.value ? value : ""}
            placeholder={native.field}
            disabled={disabled}
            maxLength={maxLength}
            autoComplete="off"
            spellCheck={false}
            aria-invalid={invalid || undefined}
            aria-describedby={
              [describedBy, native.hint].filter(Boolean).join(" ") || undefined
            }
            className={cn(fieldClass, "min-h-13 pr-12", className)}
          />
        </div>
        <Mark />
      </div>
    );
  }

  return (
    <div ref={wrap} className="relative">
      <input
        ref={field}
        id={id}
        name={name}
        type="text"
        value={value}
        required={required}
        disabled={off}
        maxLength={maxLength}
        placeholder={off && waits ? waits : placeholder}
        role="combobox"
        autoComplete="off"
        spellCheck={false}
        aria-autocomplete="list"
        aria-expanded={open && items.length > 0}
        aria-controls={list}
        aria-activedescendant={open && at >= 0 ? `${list}-${at}` : undefined}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        onChange={(e) => {
          const picked = picking.current;
          onValue(e.currentTarget.value, picked);
          // A pick, or a value put back by the page (a draft after a reload), opens nothing.
          if (!picked && document.activeElement === e.currentTarget)
            setOpen(true);
          setActive(-1);
        }}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={onKeyDown}
        onBlur={(e) => {
          close();
          onBlur?.(e);
        }}
        className={cn(
          fieldClass,
          "min-h-13",
          clearable && value ? "pr-20" : "pr-10",
          className,
        )}
      />
      {clearable && value && !off && (
        <Clear
          label={`Quitar ${value}`}
          onClear={() => {
            put("");
            field.current?.focus();
          }}
        />
      )}
      <Mark />
      <List
        id={list}
        labelId={labelId}
        items={items}
        active={at}
        open={open}
        onPick={choose}
      />
    </div>
  );
}
