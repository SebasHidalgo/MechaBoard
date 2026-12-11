"use client";

import {
  useEffect,
  useId,
  useRef,
  useState,
  type ComponentProps,
  type KeyboardEvent,
} from "react";
import { useHydrated } from "@/lib/use-hydrated";
import { cn } from "@/lib/utils";
import { fold } from "@/lib/vehicle-form";
import { Chevron } from "./chevron";
import { Input } from "./input";

// A searchable list that takes free text too (ARIA 1.2 combobox); before the scripts, a field with the browser's suggestions.

type Props = Omit<
  ComponentProps<"input">,
  "value" | "defaultValue" | "onChange" | "list" | "role"
> & {
  name: string;
  // The visible label's id: it names the list too.
  labelId: string;
  // What the list offers now.
  options: readonly string[];
  // The free-text option's words for what was typed when it is no option; null offers none.
  other: (typed: string) => string | null;
  value: string;
  onValue: (value: string, picked: boolean) => void;
};

// Starting with what was typed first, then containing it; the whole list when nothing was typed.
function matches(options: readonly string[], typed: string) {
  const q = fold(typed);
  if (!q) return [...options];
  const starts = options.filter((o) => fold(o).startsWith(q));
  const inside = options.filter(
    (o) => !fold(o).startsWith(q) && fold(o).includes(q),
  );
  return [...starts, ...inside];
}

export function Combobox({
  id,
  name,
  labelId,
  options,
  other,
  value,
  onValue,
  className,
  onBlur,
  ...props
}: Props) {
  const auto = useId();
  const field = id ?? auto;
  const list = `${field}-list`;
  const live = useHydrated();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const listRef = useRef<HTMLUListElement>(null);

  const shown = matches(options, value);
  const free = value.trim() ? other(value.trim()) : null;
  const items = [
    ...shown.map((o) => ({ label: o, value: o })),
    ...(free ? [{ label: free, value: value.trim() }] : []),
  ];
  const at = active < items.length ? active : -1;

  useEffect(() => {
    if (at < 0) return;
    listRef.current
      ?.querySelector(`#${CSS.escape(`${list}-${at}`)}`)
      ?.scrollIntoView({ block: "nearest" });
  }, [at, list]);

  const choose = (i: number) => {
    const item = items[i];
    if (!item) return;
    onValue(item.value, true);
    setOpen(false);
    setActive(-1);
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
      setActive((a) => (a + step + items.length) % Math.max(items.length, 1));
    } else if (e.key === "Enter" && open && at >= 0) {
      e.preventDefault();
      choose(at);
    } else if (e.key === "Escape" && open) {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
      setActive(-1);
    }
  };

  return (
    <span className="relative block">
      <Input
        {...props}
        id={field}
        name={name}
        value={value}
        role={live ? "combobox" : undefined}
        list={live ? undefined : `${field}-native`}
        autoComplete="off"
        aria-autocomplete={live ? "list" : undefined}
        aria-expanded={live ? open && items.length > 0 : undefined}
        aria-controls={live ? list : undefined}
        aria-activedescendant={open && at >= 0 ? `${list}-${at}` : undefined}
        onChange={(e) => {
          onValue(e.currentTarget.value, false);
          // A value put back by the page (a draft after a reload) opens nothing.
          if (document.activeElement === e.currentTarget) setOpen(true);
          setActive(-1);
        }}
        onClick={() => setOpen(true)}
        onKeyDown={onKeyDown}
        onBlur={(e) => {
          setOpen(false);
          setActive(-1);
          onBlur?.(e);
        }}
        className={cn("pr-10", className)}
      />
      <Chevron />
      {!live && (
        <datalist id={`${field}-native`}>
          {options.map((o) => (
            <option key={o} value={o} />
          ))}
        </datalist>
      )}
      {live && (
        <ul
          ref={listRef}
          id={list}
          role="listbox"
          aria-labelledby={labelId}
          hidden={!open || items.length === 0}
          className="absolute inset-x-0 top-full z-popover mt-1 max-h-72 overflow-y-auto rounded-control border-2 border-border-strong bg-surface-raised p-1 shadow-lifted"
        >
          {items.map((item, i) => (
            <li
              key={`${i}:${item.label}`}
              id={`${list}-${i}`}
              role="option"
              aria-selected={i === at}
              // The field keeps the focus: a tap on an option is not a blur.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => choose(i)}
              className={cn(
                "flex min-h-tap cursor-pointer items-center rounded-[0.625rem] px-3 py-2 text-app-field break-words",
                i === at && "bg-surface-sunken",
                free && i === items.length - 1 && "font-semibold",
              )}
            >
              {item.label}
            </li>
          ))}
        </ul>
      )}
    </span>
  );
}
