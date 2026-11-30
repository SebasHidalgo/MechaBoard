"use client";

import { useActionState, useState } from "react";
import { StaleReload } from "@/components/ui/stale-reload";
import { staleSafe } from "@/lib/stale-action";
import { Button } from "@/components/ui/button";
import { brand } from "@/lib/brand";
import { cantonLabel } from "@/lib/costa-rica";
import { AuthFrame } from "../AuthFrame";
import { createShop } from "../actions";
import {
  ShopFields,
  useAnswerKey,
  type ShopField,
  type ShopValues,
} from "./ShopFields";

// The board's sign is painted live from what is typed; `footer` is the way back or out. The form
// posts the action itself (docs/tenancy.md), and a refusal fills the fields again.
export function CreateShop({
  formToken,
  eyebrow,
  footer,
  next,
}: {
  formToken: string;
  eyebrow: string;
  footer: React.ReactNode;
  // Where the person was going before they had a shop.
  next: string;
}) {
  const [state, action, pending] = useActionState(staleSafe(createShop), null);
  const answer = useAnswerKey(state);
  const sent = state?.ok === false ? state.values : undefined;
  const defaults: ShopValues = {
    name: sent?.name ?? "",
    province: sent?.province ?? "",
    canton: sent?.canton ?? "",
    phone: sent?.phone ?? "",
  };
  // The sign, and the fields edited since the last answer (their errors are hidden).
  const [sign, setSign] = useState({ for: state, name: "", canton: "" });
  const [fixed, setFixed] = useState<{ for: typeof state; k: ShopField[] }>({
    for: state,
    k: [],
  });
  if (fixed.for !== state) setFixed({ for: state, k: [] });
  if (sign.for !== state)
    setSign({ for: state, name: defaults.name, canton: defaults.canton });
  const edit = (k: ShopField, v: string) => {
    if (k === "name" || k === "canton") setSign((s) => ({ ...s, [k]: v }));
    setFixed((f) => ({ ...f, k: [...f.k, k] }));
  };
  const error = (k: ShopField) =>
    fixed.k.includes(k) || state?.ok !== false
      ? undefined
      : state.fieldErrors?.[k];
  const formError =
    state?.ok === false && !state.fieldErrors ? state.error : undefined;

  return (
    <AuthFrame
      scene={{
        step: "crear",
        name: sign.name,
        where: sign.canton ? cantonLabel(sign.canton) : "",
      }}
      eyebrow={eyebrow}
      title={`Su taller en ${brand.name}`}
      lead={<p>Tres datos y listo. Usted queda como dueño.</p>}
    >
      <form action={action} className="grid gap-5" noValidate>
        <input type="hidden" name="formToken" value={formToken} />
        <input type="hidden" name="next" value={next} />
        {/* Locked while the answer is on its way, so it never overwrites a later correction. */}
        <fieldset disabled={pending} className="grid min-w-0 gap-5">
          <ShopFields
            key={answer}
            defaults={defaults}
            error={error}
            onEdit={edit}
          />
        </fieldset>

        {formError && (
          <p
            role="alert"
            className="rounded-control border-3 border-danger bg-surface-raised p-3 font-semibold text-danger"
          >
            {formError}
          </p>
        )}
        {state?.ok === false && state.stale && <StaleReload />}
        <Button type="submit" size="lg" className="w-full" disabled={pending}>
          {pending ? "Creando…" : "Crear taller"}
        </Button>
      </form>
      {footer}
    </AuthFrame>
  );
}
