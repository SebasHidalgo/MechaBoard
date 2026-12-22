"use client";

import {
  Buildings,
  CircleNotch,
  MagnifyingGlass,
  UserPlus,
} from "@phosphor-icons/react/dist/ssr";
import { useEffect, useId, useRef, useState } from "react";
import { PlateBadge } from "@/components/domain/plate-badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { fieldClass } from "@/components/ui/field";
import { FieldError } from "@/components/ui/field-error";
import { phoneShown, plateShown } from "@/lib/customer-display";
import {
  ID_SEARCH_HINT,
  ID_SEARCH_LIMITED,
  idWaits,
} from "@/lib/customer-form";
import { LIMITS } from "@/lib/customers";
import { pasteGuard } from "@/lib/use-field-errors";
import { useHydrated } from "@/lib/use-hydrated";
import { cn } from "@/lib/utils";
import { useOwnerFlow } from "./OwnerFlow";
import type { Owner } from "./owner";

// R11's pause after typing, as Clientes' search.
const PAUSE_MS = 200;

const row =
  "flex min-h-tap-lg w-full items-center gap-3 rounded-control border-2 border-border-subtle bg-surface-raised px-4 py-2.5 text-left transition-colors duration-(--duration-fast) ease-standard";
const picks =
  "cursor-pointer hover:border-border-strong focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus";

function Who({ owner, current = false }: { owner: Owner; current?: boolean }) {
  const more = owner.vehicleCount - owner.vehicles.length;
  return (
    <span className="grid min-w-0 flex-1 gap-1">
      <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
        <span className="font-bold break-words">{owner.name}</span>
        {owner.kind === "company" && (
          <span className="inline-flex items-center gap-1 rounded-pill border-[1.5px] border-border-strong bg-surface-paper px-2 py-px text-app-meta font-bold">
            <Buildings aria-hidden="true" weight="bold" className="size-3.5" />
            Empresa
          </span>
        )}
      </span>
      {current ? (
        <span className="text-app-label font-semibold text-ink-muted">
          Es el dueño ahora
        </span>
      ) : (
        (owner.phone || owner.vehicles.length > 0) && (
          <span className="flex flex-wrap items-center gap-1.5">
            {owner.phone && (
              <span className="mr-1.5 numeric text-app-label font-semibold">
                {phoneShown(owner.phone)}
              </span>
            )}
            {owner.vehicles.map((v) => (
              <PlateBadge
                key={`${v.noPlate}:${v.plate}`}
                size="sm"
                plate={plateShown(v.plate, v.noPlate)}
              />
            ))}
            {more > 0 && (
              <span className="numeric text-app-meta font-semibold text-ink-muted">
                y {more} más
              </span>
            )}
          </span>
        )
      )}
    </span>
  );
}

/** «Dueño» in a vehicle's form: the search and its list, or the one chosen as a card; its field belongs to the flow's form. */
export function OwnerSlot({
  form,
  field,
  problem,
  onChosen,
}: {
  // The form the choice is sent with, and its field's name there.
  form: string;
  field: string;
  problem?: string;
  // The form's answer about its owner goes once another is chosen.
  onChosen?: () => void;
}) {
  const flow = useOwnerFlow();
  const uid = useId();
  const id = (name: string) => `${uid}-${name}`;
  const Heading = flow.level === 3 ? "h3" : "h2";
  const live = useHydrated();
  const [value, setValue] = useState(flow.query);
  // A paste too long, refused whole and said at the box until it changes (docs/forms.md, "Limits").
  const [tooLong, setTooLong] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const box = useRef<HTMLInputElement>(null);
  const card = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Typed before the scripts arrived: React would draw the box as the page did, so it takes it and searches it.
    const typed = box.current?.value ?? "";
    if (typed !== value) {
      setValue(typed);
      timer.current = setTimeout(() => flow.search(typed), PAUSE_MS);
    }
    return () => clearTimeout(timer.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the scripts arrive
  }, []);
  useEffect(() => {
    if (flow.focus?.to === "card") card.current?.focus();
    if (flow.focus?.to === "search") box.current?.focus();
  }, [flow.focus]);

  const choose = (owner: Owner) => {
    // A search still waiting goes: the box says again what the list answers.
    clearTimeout(timer.current);
    setValue(flow.query);
    onChosen?.();
    flow.choose(owner);
  };
  const said = problem ?? flow.gone;
  const results = flow.results?.owners ?? [];
  const limited = !flow.failed && !!flow.results?.idLimited;
  const count = results.length;
  const status = flow.failed
    ? ""
    : flow.results === null
      ? ""
      : count === 0
        ? `Nadie con «${flow.query}».`
        : `${count} ${count === 1 ? "cliente" : "clientes"}${count === LIMITS.searchResults ? `, los ${count} primeros: escriba más para acotar` : ""}.`;
  const again: Record<string, string> = flow.query ? { q: flow.query } : {};
  const describedBy =
    [
      said && id(`${field}-error`),
      tooLong && id("q-error"),
      flow.failed && id("q-failed"),
      limited && id("q-limited"),
      id("q-hint"),
    ]
      .filter(Boolean)
      .join(" ") || undefined;

  return (
    <section aria-labelledby={id("titulo")} className="grid gap-3">
      <Heading
        id={id("titulo")}
        className="font-display text-app-heading font-extrabold"
      >
        {flow.title}
      </Heading>
      {said && <FieldError id={id(`${field}-error`)}>{said}</FieldError>}
      <input
        type="hidden"
        form={form}
        name={field}
        value={flow.chosen?.id ?? ""}
      />
      {flow.chosen ? (
        <div
          ref={card}
          tabIndex={-1}
          role="group"
          aria-labelledby={`${id("titulo")} ${id("elegido")}`}
          className="flex items-center gap-3 rounded-control border-2 border-border-strong bg-surface-paper px-4 py-3 outline-none focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus"
        >
          <span id={id("elegido")} className="contents">
            <Who owner={flow.chosen} />
          </span>
          {live ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => flow.choose(null)}
            >
              Cambiar
            </Button>
          ) : (
            <a
              href={flow.link(again)}
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              Cambiar
            </a>
          )}
        </div>
      ) : (
        <>
          <form
            action={flow.path}
            method="get"
            role="search"
            aria-label="Buscar al dueño"
            onSubmit={(e) => {
              e.preventDefault();
              clearTimeout(timer.current);
              flow.search(value, true);
            }}
            className="grid gap-2"
          >
            {Object.entries(flow.keep).map(([k, v]) => (
              <input key={k} type="hidden" name={k} value={v} />
            ))}
            <label htmlFor={id("q")} className="text-app-label font-bold">
              {flow.label}
            </label>
            <div className="flex gap-2">
              <span className="relative block min-w-0 flex-1">
                {flow.searching ? (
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
                  id={id("q")}
                  name="q"
                  type="search"
                  value={value}
                  onPaste={pasteGuard((_, text) => setTooLong(text))}
                  onChange={(e) => {
                    setTooLong(null);
                    setValue(e.target.value);
                    clearTimeout(timer.current);
                    const q = e.target.value;
                    timer.current = setTimeout(() => flow.search(q), PAUSE_MS);
                  }}
                  maxLength={LIMITS.name}
                  placeholder="Ej.: Mora, 8888-1234 o 1-0234-0567"
                  autoComplete="off"
                  enterKeyHint="search"
                  spellCheck={false}
                  aria-invalid={said || tooLong ? true : undefined}
                  aria-describedby={describedBy}
                  className={cn(fieldClass, "min-h-14 pr-3 pl-11")}
                />
              </span>
              <Button
                type="submit"
                variant="ink"
                size="lg"
                className="min-h-14"
              >
                Buscar
              </Button>
            </div>
            {tooLong && <FieldError id={id("q-error")}>{tooLong}</FieldError>}
            {flow.failed && (
              <FieldError id={id("q-failed")}>
                No se pudo buscar. Revise la conexión e intente de nuevo.
              </FieldError>
            )}
            {limited && (
              <FieldError id={id("q-limited")}>{ID_SEARCH_LIMITED}</FieldError>
            )}
            {/* Sent by «Buscar» or Enter, before the scripts too: an identification is matched. */}
            <input type="hidden" name="buscar" value="1" />
            <p id={id("q-hint")} className="text-app-label text-ink-muted">
              {idWaits(value, flow.asked ? flow.query : null)
                ? ID_SEARCH_HINT
                : "Por nombre, teléfono o cédula; lo encuentra aunque falten tildes o guiones."}
            </p>
          </form>
          <div className="grid gap-2">
            <p
              role="status"
              className={cn(
                "text-app-label font-semibold break-words text-ink-muted",
                !status && "sr-only",
              )}
            >
              {status}
            </p>
            {count > 0 && (
              // Four rows and half of the fifth: the cut row says the list scrolls (F2-F5).
              <ul
                aria-label="Clientes encontrados"
                className="grid max-h-92 gap-2 overflow-y-auto overscroll-contain rounded-control border-2 border-border-subtle bg-surface-sunken p-2"
              >
                {results.map((r) => (
                  <li key={r.id}>
                    {r.id === flow.current ? (
                      <div className={cn(row, "bg-surface-sunken")}>
                        <Who owner={r} current />
                      </div>
                    ) : live ? (
                      <button
                        type="button"
                        onClick={() => choose(r)}
                        className={cn(row, picks)}
                      >
                        <Who owner={r} />
                      </button>
                    ) : (
                      <a
                        href={flow.link({ [flow.param]: r.id })}
                        className={cn(row, picks)}
                      >
                        <Who owner={r} />
                      </a>
                    )}
                  </li>
                ))}
              </ul>
            )}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 pt-1">
              <span className="text-app-label text-ink-muted">
                ¿No es cliente todavía?
              </span>
              {live ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    clearTimeout(timer.current);
                    flow.add(value);
                  }}
                >
                  <UserPlus aria-hidden="true" weight="bold" />
                  Cliente nuevo
                </Button>
              ) : (
                <a
                  href={flow.link({ nuevo: "1", ...again })}
                  className={buttonVariants({ variant: "outline", size: "sm" })}
                >
                  <UserPlus aria-hidden="true" weight="bold" />
                  Cliente nuevo
                </a>
              )}
            </div>
          </div>
        </>
      )}
    </section>
  );
}
