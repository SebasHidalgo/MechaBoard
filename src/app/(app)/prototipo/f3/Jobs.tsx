"use client";

import {
  Camera,
  Check,
  CheckCircle,
  Circle,
  Package,
  Prohibit,
} from "@phosphor-icons/react/dist/ssr";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { firstName, type Order, URGENCY, when } from "./data";

const TONE = { urgente: "error", pronto: "wait", esperar: "plain" } as const;

// The diagnosis, job by job (R13): what was found, what to do, its parts, its photos and who did it.
export function Jobs({
  o,
  onDone,
}: {
  o: Order;
  onDone: ((job: string) => void) | null;
}) {
  return (
    <ul className="divide-y-2 divide-border-subtle rounded-panel border-2 border-border-strong bg-surface-raised">
      {o.jobs.map((j) => {
        const no = j.approved === false;
        const Mark = j.doneAt ? CheckCircle : no ? Prohibit : Circle;
        return (
          <li
            key={j.id}
            className="grid grid-cols-[1.5rem_minmax(0,1fr)] gap-x-3 gap-y-3 px-4 py-4 sm:grid-cols-[1.5rem_minmax(0,1fr)_auto] sm:px-5"
          >
            <Mark
              aria-hidden="true"
              weight={j.doneAt ? "fill" : "bold"}
              className={
                j.doneAt
                  ? "mt-0.5 size-6 text-success"
                  : "mt-0.5 size-6 text-ink-muted"
              }
            />
            <div className="grid min-w-0 gap-1.5">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                <h3 className="text-app-field font-bold">{j.work}</h3>
                <Badge tone={TONE[j.urgency]} size="sm" tail={false}>
                  {URGENCY[j.urgency]}
                </Badge>
              </div>
              <p className="max-w-[62ch] text-ink-muted">{j.found}</p>
              {(j.parts.length > 0 || j.photos > 0) && (
                <ul className="flex flex-wrap gap-x-5 gap-y-1 text-app-label">
                  {j.parts.length > 0 && (
                    <li className="flex items-start gap-1.5">
                      <Package
                        aria-hidden="true"
                        weight="bold"
                        className="mt-0.5 size-4 shrink-0"
                      />
                      {j.parts.join(", ")}
                    </li>
                  )}
                  {j.photos > 0 && (
                    <li className="flex items-start gap-1.5">
                      <Camera
                        aria-hidden="true"
                        weight="bold"
                        className="mt-0.5 size-4 shrink-0"
                      />
                      {j.photos} {j.photos === 1 ? "foto" : "fotos"}
                    </li>
                  )}
                </ul>
              )}
              <p className="text-app-label font-bold">
                {j.doneAt
                  ? `Hecho por ${firstName(j.doneBy ?? null)}, ${when(j.doneAt)}`
                  : no
                    ? "El cliente no lo aprobó"
                    : j.approved
                      ? "Aprobado, falta hacerlo"
                      : o.state === "aprobacion"
                        ? "Falta que el cliente lo apruebe"
                        : null}
              </p>
            </div>
            {onDone && j.approved && !j.doneAt && (
              <Button
                variant="ink"
                size="sm"
                className="col-start-2 justify-self-start sm:col-start-3 sm:self-center"
                aria-label={`Marcar hecho: ${j.work}`}
                onClick={() => onDone(j.id)}
              >
                <Check aria-hidden="true" weight="bold" />
                Marcar hecho
              </Button>
            )}
          </li>
        );
      })}
    </ul>
  );
}
