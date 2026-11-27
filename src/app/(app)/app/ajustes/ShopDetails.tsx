"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { staleSafe } from "@/lib/stale-action";
import { staleToast } from "@/lib/use-action";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useHydrated } from "@/lib/use-hydrated";
import {
  ShopFields,
  useAnswerKey,
  type ShopField,
  type ShopValues,
} from "../../crear-taller/ShopFields";
import { updateShopAction } from "./actions";

// The shop's name, place and phone, edited in place by owners and admins. The same fields, rules
// and messages as creating the shop; saving says so in a toast, a refusal next to its field or
// in an error toast. The form posts the action itself (docs/tenancy.md).
export function ShopDetails({
  shopId,
  initial,
}: {
  shopId: string;
  initial: ShopValues;
}) {
  const [state, action, pending] = useActionState(
    staleSafe(updateShopAction),
    null,
  );
  const answer = useAnswerKey(state);
  const live = useHydrated();
  const sent = state?.ok === false ? state.values : undefined;
  const defaults: ShopValues = {
    name: sent?.name ?? initial.name,
    province: sent?.province ?? initial.province,
    canton: sent?.canton ?? initial.canton,
    phone: sent?.phone ?? initial.phone,
  };
  // What the fields hold now, to tell a change; and the fields edited since the last answer.
  const [draft, setDraft] = useState({ for: state, ...defaults });
  const [fixed, setFixed] = useState<{ for: typeof state; k: ShopField[] }>({
    for: state,
    k: [],
  });
  if (draft.for !== state) setDraft({ for: state, ...defaults });
  if (fixed.for !== state) setFixed({ for: state, k: [] });
  const seen = useRef(state);
  // What was typed before the scripts ran never reached `edit`: read the fields once, on mount.
  const read = useRef(false);
  const readFields = (form: HTMLFormElement | null) => {
    if (!form || read.current) return;
    read.current = true;
    const now = new FormData(form);
    for (const k of Object.keys(initial) as ShopField[]) {
      const v = String(now.get(k) ?? "");
      if (v !== draft[k]) edit(k, v);
    }
  };
  // One toast per answer; a field that did not pass says so next to it instead.
  useEffect(() => {
    if (seen.current === state || !state) return;
    seen.current = state;
    if (state.ok) toast.success("Datos del taller guardados.");
    else if (state.stale) staleToast();
    else if (!state.fieldErrors) toast.error(state.error);
  }, [state]);
  const edit = (k: ShopField, v: string) => {
    setDraft((d) => ({ ...d, [k]: v }));
    setFixed((f) => ({ ...f, k: [...f.k, k] }));
  };
  const error = (k: ShopField) =>
    fixed.k.includes(k) || state?.ok !== false
      ? undefined
      : state.fieldErrors?.[k];
  const unchanged = (Object.keys(initial) as ShopField[]).every(
    (k) => draft[k] === initial[k],
  );

  return (
    <form ref={readFields} action={action} noValidate className="grid gap-5">
      <input type="hidden" name="shopId" value={shopId} />
      <fieldset disabled={pending} className="grid min-w-0 gap-5">
        <ShopFields
          // A new answer or a new saved place (from another session): fields again from it.
          key={`${answer}/${defaults.province}/${defaults.canton}`}
          defaults={defaults}
          error={error}
          onEdit={edit}
        />
      </fieldset>
      <Button
        type="submit"
        size="lg"
        className="w-full sm:w-auto sm:justify-self-start"
        // Before the scripts run there is no telling a change: the button stays on.
        disabled={pending || (live && unchanged)}
      >
        {pending ? "Guardando…" : "Guardar cambios"}
      </Button>
    </form>
  );
}
