"use client";

import { GasPump, Warning } from "@phosphor-icons/react/dist/ssr";
import {
  useCallback,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { FieldError } from "@/components/ui/field-error";
import { hearFields } from "./heard";
import { MaskedInput } from "@/components/ui/masked-input";
import {
  FUEL_LEVELS,
  FUEL_UNREADABLE,
  KM_JUMP,
  kmOf,
  kmShown,
  ODOMETER_UNREADABLE,
} from "@/lib/reception";
import type { StepValues } from "@/lib/step-values";
import { useHydrated } from "@/lib/use-hydrated";
import { cn } from "@/lib/utils";
import { NoneChoice } from "./NoneChoice";

const KM = { kind: "km" } as const;
const ODOMETER = '[name="odometer"]';
const LEVEL = '[name="fuel"]';

// What the step's fields hold now, read from them: a kept draft, a carried one and the browser's own memory write there.
function heldIn(root: HTMLElement) {
  const q = (s: string) => root.querySelector<HTMLInputElement>(s);
  return [
    q(ODOMETER)?.value.trim() ? "1" : "",
    q(`[name="${ODOMETER_UNREADABLE}"]`)?.checked ? "1" : "",
    q(`${LEVEL}:checked`)?.value ?? "",
    q(`[name="${FUEL_UNREADABLE}"]`)?.checked ? "1" : "",
  ].join("|");
}

// A reading and its «none», one choice: one panel, an «o» between (docs/design-system.md, "A «none» checkbox").
const pair =
  "grid gap-4 rounded-panel border-2 border-border-subtle bg-surface-paper p-4 sm:p-5";
function Or() {
  return (
    <p
      aria-hidden="true"
      className="flex items-center gap-3 text-app-label font-bold text-ink-muted before:h-0.5 before:flex-1 before:bg-border-subtle after:h-0.5 after:flex-1 after:bg-border-subtle"
    >
      o
    </p>
  );
}

const heldInput =
  "aria-disabled:cursor-not-allowed aria-disabled:border-border-subtle aria-disabled:bg-surface-sunken aria-disabled:text-ink-muted";

/** Step 4 (R8, F2-H3): the mileage or «No se puede leer el kilometraje», the fuel or «No se puede ver el combustible»; each pair excludes itself, both ways. */
export function ReadingFields({
  values: v,
  errors,
  setProblem,
  lastKm,
}: {
  values: StepValues;
  errors: Partial<Record<string, string>>;
  setProblem: (name: string, problem: string | null) => void;
  // The vehicle's last reading, with its date as the page wrote it.
  lastKm: { km: number; at: string } | null;
}) {
  const live = useHydrated();
  const uid = useId();
  const id = (name: string) => `${uid}-${name}`;
  const root = useRef<HTMLDivElement>(null);
  const [km, setKm] = useState(v.odometer);
  const heard = useCallback(
    (changed: () => void) => hearFields(root.current, changed),
    [],
  );
  const drawn = [
    v.odometer.trim() ? "1" : "",
    v.odometerUnreadable,
    v.fuel,
    v.fuelUnreadable,
  ].join("|");
  const held = useSyncExternalStore(
    heard,
    () => (root.current ? heldIn(root.current) : drawn),
    () => drawn,
  );
  const [typedKm, noKm, level, noFuel] = held.split("|");
  const kmNone = noKm === "1";
  const fuelNone = noFuel === "1";
  // With scripts: before them, the server refuses both of a pair together, at its checkbox.
  const kmHeld = live && kmNone;
  const levelHeld = live && fuelNone;
  const has = (s: string) => !!root.current?.querySelector(s);

  const typed = kmOf(km);
  const read = typed !== null && !Number.isNaN(typed) ? typed : null;
  const lower = lastKm && read !== null && read < lastKm.km;
  const jump = lastKm && read !== null && read - lastKm.km > KM_JUMP;
  const describe = (...names: (string | false | undefined)[]) =>
    names
      .filter((n): n is string => !!n)
      .map(id)
      .join(" ") || undefined;
  // «Quitar el nivel»: no level chosen, as before one was; the focus stays in the gauge.
  const clearLevel = () => {
    const levels = [
      ...(root.current?.querySelectorAll<HTMLInputElement>(LEVEL) ?? []),
    ];
    for (const r of levels) r.checked = false;
    levels[0]?.dispatchEvent(new Event("input", { bubbles: true }));
    levels[0]?.dispatchEvent(new Event("change", { bubbles: true }));
    levels[0]?.focus();
  };

  return (
    <div
      ref={root}
      className="grid gap-5 sm:max-w-xl lg:max-w-4xl lg:grid-cols-2 lg:items-start"
    >
      <div data-pair="odometer" className={pair}>
        <div className="grid gap-1.5">
          <label htmlFor={id("odometer")} className="text-app-label font-bold">
            Kilometraje
          </label>
          <div className="relative">
            <MaskedInput
              id={id("odometer")}
              name="odometer"
              format={KM}
              autoComplete="off"
              defaultValue={v.odometer}
              placeholder="Ej.: 45 300"
              readOnly={kmHeld}
              aria-disabled={kmHeld || undefined}
              className={cn(
                "min-h-tap-lg pr-14 numeric text-app-title font-bold",
                heldInput,
              )}
              onChange={(e) => setKm(e.currentTarget.value)}
              onProblem={(p) => setProblem("odometer", p)}
              aria-invalid={errors.odometer ? true : undefined}
              aria-describedby={describe(
                errors.odometer && "odometer-error",
                "odometer-hint",
                kmNone && "odometer-nota",
              )}
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 right-4 -translate-y-1/2 font-bold text-ink-muted"
            >
              km
            </span>
          </div>
          {errors.odometer && (
            <FieldError id={id("odometer-error")}>{errors.odometer}</FieldError>
          )}
          {kmNone && (
            <p
              id={id("odometer-nota")}
              className="text-app-label text-ink-muted"
            >
              Desmarque «No se puede leer el kilometraje» para escribirlo.
            </p>
          )}
          <p id={id("odometer-hint")} className="text-app-label text-ink-muted">
            {lastKm ? (
              <>
                Última vez:{" "}
                <span className="numeric font-bold text-ink">
                  {kmShown(lastKm.km)}
                </span>{" "}
                ({lastKm.at}).
              </>
            ) : (
              "Primera visita: no hay lectura anterior."
            )}
          </p>
          <div role="status" className="empty:hidden">
            {lastKm && read !== null && (lower || jump) && (
              <p className="flex items-start gap-2 rounded-control border-2 border-warning bg-warning-soft px-3 py-2.5 text-app-label">
                <Warning
                  aria-hidden="true"
                  weight="bold"
                  className="mt-0.5 size-4.5 shrink-0 text-warning"
                />
                <span>
                  {lower
                    ? `Es menos que la última vez (${kmShown(lastKm.km)}). Revise el número; si cambiaron el tablero, siga.`
                    : `Son ${kmShown(read - lastKm.km)} más que la última vez. Revise que no sobre un número.`}
                </span>
              </p>
            )}
          </div>
        </div>
        <Or />
        <NoneChoice
          name={ODOMETER_UNREADABLE}
          label="No se puede leer el kilometraje"
          defaultChecked={v.odometerUnreadable === "1"}
          held={typedKm === "1"}
          heldNote="Para elegirlo, borre primero el kilometraje."
          problem={errors[ODOMETER_UNREADABLE]}
          holds={() =>
            !!root.current
              ?.querySelector<HTMLInputElement>(ODOMETER)
              ?.value.trim()
          }
        />
      </div>

      <div data-pair="fuel" className={pair}>
        <fieldset
          className="grid gap-3"
          aria-invalid={errors.fuel ? true : undefined}
          aria-describedby={describe(
            errors.fuel && "fuel-error",
            fuelNone && "fuel-nota",
          )}
        >
          <legend className="mb-3 flex items-center gap-2 text-app-label font-bold">
            <GasPump aria-hidden="true" weight="bold" className="size-5" />
            Combustible
          </legend>
          <div
            className={cn(
              "grid grid-cols-5 overflow-hidden rounded-control border-2",
              levelHeld ? "border-border-subtle" : "border-border-strong",
            )}
          >
            {FUEL_LEVELS.map((f) => (
              <label
                key={f.value}
                // The level chosen and every one under it filled, as a gauge reads; no scripts needed.
                className={cn(
                  "group/level relative grid min-h-18 place-items-center border-l-2 font-bold transition-colors duration-(--duration-fast) first:border-l-0 has-focus-visible:outline-3 has-focus-visible:-outline-offset-4 has-focus-visible:outline-focus",
                  levelHeld
                    ? "cursor-not-allowed border-border-subtle bg-surface-sunken text-ink-muted"
                    : "cursor-pointer border-border-strong bg-surface-raised hover:bg-surface-paper active:bg-surface-sunken has-checked:border-l-border-subtle has-checked:bg-surface-inverse has-checked:text-ink-inverse [&:has(~label_input:checked)]:border-l-border-subtle [&:has(~label_input:checked)]:bg-surface-inverse [&:has(~label_input:checked)]:text-ink-inverse",
                  f.value === 0 || f.value === 4
                    ? "text-app-label"
                    : "text-app-title",
                )}
              >
                <input
                  type="radio"
                  name="fuel"
                  value={f.value}
                  defaultChecked={v.fuel === String(f.value)}
                  aria-label={f.name}
                  aria-disabled={levelHeld || undefined}
                  aria-describedby={fuelNone ? id("fuel-nota") : undefined}
                  // Held while «No se puede ver el combustible» is marked, read at the click: arrows included.
                  onClick={(e) =>
                    has(`[name="${FUEL_UNREADABLE}"]:checked`) &&
                    e.preventDefault()
                  }
                  className="sr-only"
                />
                <span
                  aria-hidden="true"
                  className="decoration-accent decoration-[3px] underline-offset-6 group-has-checked/level:underline"
                >
                  {f.label}
                </span>
              </label>
            ))}
          </div>
          {errors.fuel && (
            <FieldError id={id("fuel-error")}>{errors.fuel}</FieldError>
          )}
          {fuelNone && (
            <p id={id("fuel-nota")} className="text-app-label text-ink-muted">
              Desmarque «No se puede ver el combustible» para elegir el nivel.
            </p>
          )}
          {/* Before the scripts, a level is taken back by this choice; with them, by «Quitar el nivel», its room kept while there is none. */}
          {!live ? (
            <label className="-my-2 flex min-h-tap cursor-pointer items-center gap-2 justify-self-start font-bold">
              <input
                type="radio"
                name="fuel"
                value=""
                defaultChecked={!v.fuel}
                className="size-5 accent-surface-inverse"
              />
              Sin nivel
            </label>
          ) : (
            <button
              type="button"
              onClick={clearLevel}
              className={cn(
                "-my-2 -ml-3 inline-flex min-h-tap cursor-pointer items-center justify-self-start rounded-pill px-3 font-bold underline underline-offset-4 hover:bg-surface-sunken focus-visible:outline-3 focus-visible:outline-focus",
                level === "" && "invisible",
              )}
            >
              Quitar el nivel
            </button>
          )}
        </fieldset>
        <Or />
        <NoneChoice
          name={FUEL_UNREADABLE}
          label="No se puede ver el combustible"
          defaultChecked={v.fuelUnreadable === "1"}
          held={level !== ""}
          heldNote="Para elegirlo, quite primero el nivel de combustible."
          problem={errors[FUEL_UNREADABLE]}
          holds={() => has(`${LEVEL}:checked`)}
        />
      </div>
    </div>
  );
}
