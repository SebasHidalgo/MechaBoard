"use client";

import { CircleNotch, MagnifyingGlass } from "@phosphor-icons/react/dist/ssr";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { fieldClass } from "@/components/ui/field";
import { FieldError } from "@/components/ui/field-error";
import { LIMITS } from "@/lib/customers";
import { pasteGuard } from "@/lib/use-field-errors";
import { cn } from "@/lib/utils";

// R11's pause after typing.
const PAUSE_MS = 200;

const target = (path: string, q: string) =>
  q.trim() ? `${path}?q=${encodeURIComponent(q.trim())}` : path;

// A GET form before the scripts; with them, the results follow the typing, 200 ms after it stops. Clientes', and «Cambiar dueño»'s.
export function CustomerSearch({
  query,
  path = "/app/clientes",
  label = "Buscar por placa, nombre o teléfono",
}: {
  query: string;
  path?: string;
  label?: string;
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
  const go = (q: string) => {
    setSent(q);
    start(() => router.replace(target(path, q), { scroll: false }));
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
      aria-label="Clientes"
      onSubmit={(e) => {
        e.preventDefault();
        clearTimeout(timer.current);
        go(value);
      }}
      className="grid gap-2"
    >
      <label htmlFor="q" className="text-app-label font-bold">
        {label}
      </label>
      <div className="flex gap-2">
        <span className="relative block min-w-0 flex-1">
          <MagnifyingGlass
            aria-hidden="true"
            weight="bold"
            className="pointer-events-none absolute top-1/2 left-3.5 size-5.5 -translate-y-1/2 text-ink-muted"
          />
          <input
            ref={box}
            id="q"
            name="q"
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
            maxLength={LIMITS.name}
            placeholder="Ej.: ABC-123, Mora o 8888-1234"
            autoComplete="off"
            enterKeyHint="search"
            spellCheck={false}
            aria-invalid={problem ? true : undefined}
            aria-describedby={problem ? "q-error q-hint" : "q-hint"}
            className={cn(fieldClass, "min-h-14 pr-11 pl-11")}
          />
          {pending && (
            <CircleNotch
              aria-hidden="true"
              weight="bold"
              className="pointer-events-none absolute top-1/2 right-3.5 size-5 -translate-y-1/2 animate-spin text-ink-muted motion-reduce:animate-none"
            />
          )}
        </span>
        <Button type="submit" variant="ink" size="lg" className="min-h-14">
          Buscar
        </Button>
      </div>
      {problem && <FieldError id="q-error">{problem}</FieldError>}
      <p id="q-hint" className="text-app-label text-ink-muted">
        Lo encuentra sin tildes ni guiones, y aunque tenga un error.
      </p>
    </form>
  );
}
