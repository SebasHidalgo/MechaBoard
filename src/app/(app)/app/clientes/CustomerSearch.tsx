"use client";

import { CircleNotch, MagnifyingGlass } from "@phosphor-icons/react/dist/ssr";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { fieldClass } from "@/components/ui/field";
import { FieldError } from "@/components/ui/field-error";
import { ID_SEARCH_HINT, idWaits } from "@/lib/customer-form";
import { LIMITS } from "@/lib/customers";
import { pasteGuard } from "@/lib/use-field-errors";
import { useSearchPause } from "@/lib/use-search-pause";
import { cn } from "@/lib/utils";
import { useSaysTyped } from "./SearchTyped";

// The address with the query; `buscar` once Enter or «Buscar» sent it, which matches an identification (F2-F3).
function target(
  path: string,
  param: string,
  q: string,
  sent: boolean,
  keep: Record<string, string> = {},
) {
  const to = new URLSearchParams({
    ...(q.trim() && { [param]: q.trim(), ...(sent && { buscar: "1" }) }),
    ...keep,
  }).toString();
  return to ? `${path}?${to}` : path;
}

// A GET form before the scripts; with them, the results follow the typing, 200 ms after it stops. Clientes', reception's plate and the board's.
export function CustomerSearch({
  query,
  asked,
  path = "/app/clientes",
  label = "Buscar por placa, nombre o teléfono",
  param = "q",
  name = "Clientes",
  placeholder = "Ej.: ABC-123, Mora o 8888-1234",
  hint = "Lo encuentra sin tildes ni guiones, y aunque tenga un error.",
  maxLength = LIMITS.name,
  face = false,
  keep,
}: {
  query: string;
  // Clientes': the query was sent by Enter or «Buscar»; reception's plate has no identification to wait for.
  asked?: boolean;
  path?: string;
  label?: string;
  param?: string;
  // The search's accessible name.
  name?: string;
  placeholder?: string;
  // None, for a search its label explains.
  hint?: string;
  maxLength?: number;
  // Reception's step 1 (F2-F4, as the prototype): drawn as the plate itself, it searches as one types; Enter sends it before the scripts.
  face?: boolean;
  // What else the address says and a search leaves as it is: the board's other filter.
  keep?: Record<string, string>;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [value, setValue] = useState(query);
  // The last query this box sent, and the address's: a new one it did not send came from a tab or Back.
  const [sent, setSent] = useState(query);
  const [seen, setSeen] = useState(query);
  if (query !== seen) {
    setSeen(query);
    if (query !== sent.trim()) setValue(query);
  }
  // A paste too long, refused whole and said at the box until it changes (docs/forms.md, "Limits").
  const [problem, setProblem] = useState<string | null>(null);
  const pause = useSearchPause();
  useSaysTyped(value);
  const box = useRef<HTMLInputElement>(null);
  const id = useId();
  // As it is when the search goes, 200 ms after the typing.
  const kept = useRef(keep);
  useEffect(() => {
    kept.current = keep;
  }, [keep]);
  const go = (q: string, byId = false) => {
    setSent(q);
    start(() =>
      router.replace(
        target(path, param, q, byId && asked !== undefined, kept.current),
        { scroll: false },
      ),
    );
  };
  useEffect(() => {
    // Typed before the scripts arrived, or left for another page before it was searched: React would draw the box empty again, so it takes it and searches it.
    const typed = box.current?.value ?? "";
    if (typed !== value) setValue(typed);
    if (typed.trim() !== query) pause.soon(() => go(typed));
    return pause.drop;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the scripts arrive or the page is back
  }, []);
  const input = (
    <input
      ref={box}
      id={id}
      name={param}
      type="search"
      value={value}
      onPaste={pasteGuard((_, text) => setProblem(text))}
      onChange={(e) => {
        setProblem(null);
        setValue(e.target.value);
        const q = e.target.value;
        pause.soon(() => go(q));
      }}
      maxLength={maxLength}
      placeholder={placeholder}
      autoComplete="off"
      enterKeyHint="search"
      spellCheck={false}
      aria-invalid={problem ? true : undefined}
      aria-describedby={
        cn(problem && `${id}-error`, hint && `${id}-hint`) || undefined
      }
      {...(face && { autoFocus: !query, autoCapitalize: "characters" })}
      className={
        face
          ? "w-full min-w-0 bg-transparent text-center plate-text text-[2.75rem] leading-none text-ink uppercase outline-none placeholder:font-sans placeholder:text-app-heading placeholder:font-semibold placeholder:tracking-normal placeholder:text-ink-placeholder placeholder:normal-case sm:text-[3.75rem] [&::-webkit-search-cancel-button]:hidden"
          : cn(fieldClass, "min-h-14 pr-3 pl-11")
      }
    />
  );
  return (
    <form
      action={path}
      method="get"
      role="search"
      aria-label={name}
      onSubmit={(e) => {
        e.preventDefault();
        pause.drop();
        go(value, true);
      }}
      className="grid gap-2"
    >
      <label htmlFor={id} className="text-app-label font-bold">
        {label}
      </label>
      {face ? (
        <span className="relative grid cursor-text justify-items-center rounded-plate border-[3px] border-border-strong bg-surface-raised px-4 pt-2.5 pb-3 transition-colors duration-(--duration-fast) has-focus-visible:outline-3 has-focus-visible:outline-offset-3 has-focus-visible:outline-focus has-aria-invalid:border-danger has-aria-invalid:bg-danger-soft">
          <span
            aria-hidden="true"
            className="text-app-meta font-bold tracking-[0.28em] text-ink-muted uppercase"
          >
            Costa Rica
          </span>
          {input}
          {pending && (
            <CircleNotch
              aria-hidden="true"
              weight="bold"
              className="pointer-events-none absolute top-3 right-3 size-5.5 animate-spin text-ink-muted motion-reduce:animate-none"
            />
          )}
        </span>
      ) : (
        <div className="flex gap-2">
          <span className="relative block min-w-0 flex-1">
            {/* While it searches, the spinner takes the glass's place: the right side stays the text's. */}
            {pending ? (
              <CircleNotch
                aria-hidden="true"
                weight="bold"
                className="pointer-events-none absolute top-1/2 left-3.5 size-5.5 -translate-y-1/2 animate-spin text-ink-muted motion-reduce:animate-none"
              />
            ) : (
              <MagnifyingGlass
                aria-hidden="true"
                weight="bold"
                className="pointer-events-none absolute top-1/2 left-3.5 size-5.5 -translate-y-1/2 text-ink-muted"
              />
            )}
            {input}
          </span>
          <Button type="submit" variant="ink" size="lg" className="min-h-14">
            Buscar
          </Button>
        </div>
      )}
      {problem && <FieldError id={`${id}-error`}>{problem}</FieldError>}
      {/* Sent by «Buscar» or Enter, before the scripts too: an identification is matched. */}
      {asked !== undefined && <input type="hidden" name="buscar" value="1" />}
      {Object.entries(keep ?? {}).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      {hint && (
        <p id={`${id}-hint`} className="text-app-label text-ink-muted">
          {asked !== undefined && idWaits(value, asked ? query : null)
            ? ID_SEARCH_HINT
            : hint}
        </p>
      )}
    </form>
  );
}
