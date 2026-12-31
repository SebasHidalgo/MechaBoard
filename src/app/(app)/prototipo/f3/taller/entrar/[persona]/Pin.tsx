"use client";

import { Backspace, LockKey } from "@phosphor-icons/react/dist/ssr";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { BackLink } from "@/components/ui/back-link";
import { FieldError } from "@/components/ui/field-error";
import { Notice } from "@/components/ui/notice";
import { cn } from "@/lib/utils";
import { BASE, person } from "../../../data";
import { DeviceShell } from "../../../DeviceShell";
import { DEMO_PIN, tryPin, TRIES, useDemo } from "../../../store";

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9"];
const key =
  "grid min-h-16 cursor-pointer place-items-center rounded-control border-2 border-border-strong bg-surface-raised font-display text-app-figure font-extrabold select-none hover:bg-surface-paper focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus active:bg-surface-sunken";

// Four digits on keys as big as a thumb with a glove (R19): the fourth sends them.
export function Pin({ id }: { id: string }) {
  const router = useRouter();
  const wrong = useDemo().wrong[id] ?? 0;
  const who = person(id)!;
  const [typed, setTyped] = useState("");
  const locked = wrong >= TRIES;
  const add = (digit: string) => {
    if (locked) return;
    const next = `${typed}${digit}`;
    if (next.length < 4) return setTyped(next);
    setTyped("");
    if (tryPin(id, next)) router.push(`${BASE}/taller/mio`);
  };
  useEffect(() => {
    const press = (e: KeyboardEvent) => {
      if (/^\d$/.test(e.key)) add(e.key);
      else if (e.key === "Backspace") setTyped((t) => t.slice(0, -1));
    };
    window.addEventListener("keydown", press);
    return () => window.removeEventListener("keydown", press);
  });
  return (
    <DeviceShell ids={[19, 20, 21]}>
      <div className="mx-auto grid max-w-sm gap-6">
        <div>
          <BackLink href={`${BASE}/taller/entrar`}>No soy yo</BackLink>
          <h1 className="mt-1 font-display text-app-hero font-extrabold">
            {who.name}
          </h1>
        </div>
        {locked ? (
          <Notice tone="danger" title="PIN bloqueado por 15 minutos">
            Se escribió mal {TRIES} veces. Espere, o pídale uno nuevo a Dueño o
            Administración. En el prototipo, recargue la página.
          </Notice>
        ) : (
          <>
            <div className="grid gap-3">
              <p id="pin-pide" className="text-app-field font-bold">
                Escriba su PIN
              </p>
              <div
                role="img"
                aria-label={`${typed.length} de 4 números escritos`}
                className="grid grid-cols-4 gap-3"
              >
                {[0, 1, 2, 3].map((i) => (
                  <span
                    key={i}
                    className={cn(
                      "grid h-16 place-items-center rounded-control border-2 bg-surface-raised",
                      i === typed.length
                        ? "border-border-strong shadow-[inset_0_-5px_0_var(--color-accent)]"
                        : "border-border-field",
                    )}
                  >
                    {i < typed.length && (
                      <span className="size-4 rounded-pill bg-ink" />
                    )}
                  </span>
                ))}
              </div>
              <div role="alert">
                {wrong > 0 && (
                  <FieldError id="pin-error">
                    Ese no es el PIN.{" "}
                    {TRIES - wrong === 1
                      ? "Le queda 1 intento."
                      : `Le quedan ${TRIES - wrong} intentos.`}
                  </FieldError>
                )}
              </div>
            </div>
            <div
              role="group"
              aria-labelledby="pin-pide"
              className="grid grid-cols-3 gap-3"
            >
              {KEYS.map((k) => (
                <button
                  key={k}
                  type="button"
                  className={key}
                  onClick={() => add(k)}
                >
                  {k}
                </button>
              ))}
              <button
                type="button"
                aria-label="Borrar el último"
                className={cn(key, "bg-surface-paper")}
                onClick={() => setTyped((t) => t.slice(0, -1))}
              >
                <Backspace
                  aria-hidden="true"
                  weight="bold"
                  className="size-7"
                />
              </button>
              <button type="button" className={key} onClick={() => add("0")}>
                0
              </button>
            </div>
          </>
        )}
        <p className="flex items-start gap-2 rounded-control border-2 border-dashed border-border-field px-3 py-2.5 text-app-label text-ink-muted">
          <LockKey
            aria-hidden="true"
            weight="bold"
            className="mt-0.5 size-4 shrink-0"
          />
          <span>
            Prototipo: el PIN de todos es{" "}
            <span className="numeric font-bold text-ink">{DEMO_PIN}</span>.
            Pruebe otro para ver el bloqueo.
          </span>
        </p>
      </div>
    </DeviceShell>
  );
}
