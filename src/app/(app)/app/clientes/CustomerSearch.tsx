"use client";

import { CircleNotch, MagnifyingGlass } from "@phosphor-icons/react/dist/ssr";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { fieldClass } from "@/components/ui/field";
import { FieldError } from "@/components/ui/field-error";
import { ID_SEARCH_HINT, idWaits } from "@/lib/customer-form";
import { LIMITS } from "@/lib/customers";
import { pasteGuard } from "@/lib/use-field-errors";
import { cn } from "@/lib/utils";

// R11's pause after typing.
const PAUSE_MS = 200;

// The address with the query; `buscar` once Enter or «Buscar» sent it, which matches an identification (F2-F3).
function target(path: string, param: string, q: string, sent: boolean) {
  return q.trim()
    ? `${path}?${new URLSearchParams({ [param]: q.trim(), ...(sent && { buscar: "1" }) })}`
    : path;
}

// A GET form before the scripts; with them, the results follow the typing, 200 ms after it stops. Clientes' and reception's plate.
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
  hint?: string;
  maxLength?: number;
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
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const box = useRef<HTMLInputElement>(null);
  const go = (q: string, byId = false) => {
    setSent(q);
    start(() =>
      router.replace(target(path, param, q, byId && asked !== undefined), {
        scroll: false,
      }),
    );
  };
  useEffect(() => {
    // Typed before the scripts arrived: React would draw the box empty again, so it takes it and searches it.
    const typed = box.current?.value ?? "";
    if (typed !== value) {
      setValue(typed);
      timer.current = setTimeout(() => go(typed), PAUSE_MS);
    }
    return () => clearTimeout(timer.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the scripts arrive
  }, []);
  return (
    <form
      action={path}
      method="get"
      role="search"
      aria-label={name}
      onSubmit={(e) => {
        e.preventDefault();
        clearTimeout(timer.current);
        go(value, true);
      }}
      className="grid gap-2"
    >
      <label htmlFor={param} className="text-app-label font-bold">
        {label}
      </label>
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
          <input
            ref={box}
            id={param}
            name={param}
            type="search"
            value={value}
            onPaste={pasteGuard((_, text) => setProblem(text))}
            onChange={(e) => {
              setProblem(null);
              setValue(e.target.value);
              clearTimeout(timer.current);
              const q = e.target.value;
              timer.current = setTimeout(() => go(q), PAUSE_MS);
            }}
            maxLength={maxLength}
            placeholder={placeholder}
            autoComplete="off"
            enterKeyHint="search"
            spellCheck={false}
            aria-invalid={problem ? true : undefined}
            aria-describedby={
              problem ? `${param}-error ${param}-hint` : `${param}-hint`
            }
            className={cn(fieldClass, "min-h-14 pr-3 pl-11")}
          />
        </span>
        <Button type="submit" variant="ink" size="lg" className="min-h-14">
          Buscar
        </Button>
      </div>
      {problem && <FieldError id={`${param}-error`}>{problem}</FieldError>}
      {/* Sent by «Buscar» or Enter, before the scripts too: an identification is matched. */}
      {asked !== undefined && <input type="hidden" name="buscar" value="1" />}
      <p id={`${param}-hint`} className="text-app-label text-ink-muted">
        {asked !== undefined && idWaits(value, asked ? query : null)
          ? ID_SEARCH_HINT
          : hint}
      </p>
    </form>
  );
}
