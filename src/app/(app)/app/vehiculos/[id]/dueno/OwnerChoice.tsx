"use client";

import { Buildings } from "@phosphor-icons/react/dist/ssr";
import { useActionState } from "react";
import { PlateBadge } from "@/components/domain/plate-badge";
import { Button } from "@/components/ui/button";
import { legendClass } from "@/components/ui/field";
import { FieldError } from "@/components/ui/field-error";
import { AnswerToast, ToastGone } from "@/components/ui/toast";
import { refusalToast } from "@/lib/answer";
import { phoneShown, plateShown } from "@/lib/customer-display";
import { staleSafe } from "@/lib/stale-action";
import { useFieldErrors } from "@/lib/use-field-errors";
import type { ActionResult } from "@/shared/result";
import { changeOwnerAction } from "../../actions";

type Row = {
  id: string;
  kind: string;
  name: string;
  phone: string | null;
  vehicles: { plate: string; noPlate: boolean }[];
};

// «Cambiar dueño» (F2-E; docs/f2.md, R7): one customer of the search, chosen; a choice, so nothing is kept on a reload.
export function OwnerChoice({
  shopId,
  vehicleId,
  ownerId,
  formToken,
  query,
  volver,
  rows,
  answer,
}: {
  shopId: string;
  vehicleId: string;
  ownerId: string;
  formToken: string;
  query: string;
  // A reception's step 2 it came from, to go back to.
  volver: string | null;
  rows: Row[];
  answer: ActionResult<never> | null;
}) {
  const [state, submit, pending] = useActionState(
    staleSafe(changeOwnerAction),
    answer,
  );
  const { errors, onChange } = useFieldErrors(state);
  const refused = refusalToast(state, ["ownerId"]);
  const error = errors.ownerId;
  return (
    <form action={submit} onChange={onChange} className="grid gap-6">
      {refused ? (
        <AnswerToast {...refused} id="dueno" stamp={state} />
      ) : (
        state?.ok === false && <ToastGone id="dueno" stamp={state} />
      )}
      <input type="hidden" name="shopId" value={shopId} />
      <input type="hidden" name="vehicleId" value={vehicleId} />
      <input type="hidden" name="q" value={query} />
      {volver && <input type="hidden" name="volver" value={volver} />}
      <input type="hidden" name="formToken" value={formToken} />
      <fieldset
        disabled={pending}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? "ownerId-error" : undefined}
        className="grid"
      >
        <legend className={legendClass}>Quién queda como dueño</legend>
        <ul className="grid gap-2">
          {rows.map((r) => {
            const current = r.id === ownerId;
            return (
              <li key={r.id}>
                <label className="flex min-h-tap-lg cursor-pointer items-center gap-3 rounded-control border-2 border-border-subtle bg-surface-raised px-4 py-3 transition-colors duration-(--duration-fast) ease-standard has-checked:border-border-strong has-checked:bg-surface-paper has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus has-disabled:cursor-not-allowed has-disabled:bg-surface-sunken">
                  <input
                    type="radio"
                    name="ownerId"
                    value={r.id}
                    disabled={current}
                    className="size-6 shrink-0 cursor-pointer accent-ink disabled:cursor-not-allowed"
                  />
                  <span className="grid min-w-0 flex-1 gap-1">
                    <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="font-bold break-words">{r.name}</span>
                      {r.kind === "company" && (
                        <span className="inline-flex items-center gap-1 rounded-pill border-[1.5px] border-border-strong bg-surface-paper px-2 py-px text-app-meta font-bold">
                          <Buildings
                            aria-hidden="true"
                            weight="bold"
                            className="size-3.5"
                          />
                          Empresa
                        </span>
                      )}
                    </span>
                    {current ? (
                      <span className="text-app-label font-semibold text-ink-muted">
                        Es el dueño ahora
                      </span>
                    ) : (
                      (r.phone || r.vehicles.length > 0) && (
                        <span className="flex flex-wrap items-center gap-1.5">
                          {r.phone && (
                            <span className="mr-1.5 numeric text-app-label font-semibold">
                              {phoneShown(r.phone)}
                            </span>
                          )}
                          {r.vehicles.map((v) => (
                            <PlateBadge
                              key={`${v.noPlate}:${v.plate}`}
                              size="sm"
                              plate={plateShown(v.plate, v.noPlate)}
                            />
                          ))}
                        </span>
                      )
                    )}
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
        {error && (
          <FieldError id="ownerId-error" className="mt-2">
            {error}
          </FieldError>
        )}
      </fieldset>
      <div className="border-t-2 border-border-subtle pt-6">
        <Button
          type="submit"
          size="lg"
          disabled={pending}
          aria-busy={pending || undefined}
          className="w-full sm:w-auto"
        >
          {pending ? "Cambiando…" : "Cambiar dueño"}
        </Button>
      </div>
    </form>
  );
}
