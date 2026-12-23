"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { useKept } from "@/components/kept-form";
import { useSavedElsewhere, type Saved } from "@/components/saved-elsewhere";
import { AnswerToast, ToastGone } from "@/components/ui/toast";
import { refusalToast } from "@/lib/answer";
import { asSent } from "@/lib/as-sent";
import { shopParts, type ShopFormValues } from "@/lib/form-parts";
import { staleSafe } from "@/lib/stale-action";
import { PressButton } from "@/components/ui/press-button";
import { useHydrated } from "@/lib/use-hydrated";
import {
  SHOP_FIELDS,
  ShopFields,
  useAnswerKey,
  type ShopField,
} from "../../ShopFields";
import { updateShopAction } from "./actions";

type DetailsField = keyof ShopFormValues;

// Edited in place by owners and admins; the form posts the action itself (docs/tenancy.md).
export function ShopDetails({
  shopId,
  now,
  me,
}: {
  shopId: string;
  now: Saved<ShopFormValues>;
  me: string;
}) {
  const kept = useKept();
  const [state, action, pending] = useActionState(
    staleSafe(updateShopAction),
    kept.answer,
  );
  const { saved } = kept;
  useEffect(() => {
    if (state?.ok) saved();
  }, [state, saved]);
  const answer = useAnswerKey(state);
  const live = useHydrated();
  const box = useRef<HTMLFormElement>(null);
  const elsewhere = useSavedElsewhere({
    form: box,
    parts: shopParts,
    what: "los datos del taller",
    now,
    me,
    page: "/app/ajustes",
    state,
    pending,
  });
  const initial = elsewhere.drawn;
  const defaults = asSent(initial, elsewhere.sent);
  // What the fields hold now, to tell a change; and the fields edited since the last answer.
  const [draft, setDraft] = useState({ for: state, ...defaults });
  const [fixed, setFixed] = useState<{
    for: typeof state;
    k: DetailsField[];
  }>({
    for: state,
    k: [],
  });
  if (draft.for !== state) setDraft({ for: state, ...defaults });
  if (fixed.for !== state) setFixed({ for: state, k: [] });
  // What was typed before the scripts ran never reached `edit`: read the fields once, on mount.
  const read = useRef(false);
  const readFields = (form: HTMLFormElement | null) => {
    box.current = form;
    if (!form || read.current) return;
    read.current = true;
    const now = new FormData(form);
    for (const k of Object.keys(initial) as DetailsField[]) {
      const v = String(now.get(k) ?? "");
      if (v !== draft[k]) edit(k, v);
    }
  };
  // One toast per answer; a field that did not pass says so next to it instead.
  const refused = elsewhere.said ? null : refusalToast(state, SHOP_FIELDS);
  const edit = (k: DetailsField, v: string) => {
    setDraft((d) => ({ ...d, [k]: v }));
    setFixed((f) => ({ ...f, k: [...f.k, k] }));
  };
  const error = (k: ShopField) =>
    fixed.k.includes(k) || state?.ok !== false
      ? undefined
      : state.fieldErrors?.[k];
  const unchanged = (Object.keys(initial) as DetailsField[]).every(
    (k) => draft[k] === initial[k],
  );

  return (
    <form ref={readFields} action={action} noValidate className="grid gap-5">
      {state?.ok && (
        <AnswerToast
          variant="success"
          text="Datos del taller guardados."
          id="taller"
          stamp={state}
        />
      )}
      {refused ? (
        <AnswerToast {...refused} id="taller" stamp={state} />
      ) : (
        state?.ok === false && <ToastGone id="taller" stamp={state} />
      )}
      <input type="hidden" name="shopId" value={shopId} />
      {elsewhere.hidden}
      {elsewhere.comparison}
      <fieldset disabled={pending} className="grid min-w-0 gap-5">
        <ShopFields
          // A new answer or a new saved place (from another session): fields again from it.
          key={`${answer}/${defaults.province}/${defaults.canton}`}
          defaults={defaults}
          error={error}
          onEdit={edit}
          mark={{
            defaultChecked: defaults.landlineWhatsapp === "on",
            onChange: (on) => edit("landlineWhatsapp", on ? "on" : ""),
          }}
        />
      </fieldset>
      {elsewhere.notice}
      <PressButton
        type="submit"
        size="lg"
        className="w-full aria-disabled:cursor-default sm:w-auto sm:justify-self-start"
        // Before the scripts run there is no telling a change: the button stays on.
        pending={pending || (live && unchanged)}
        aria-busy={pending || undefined}
      >
        {pending ? "Guardando…" : "Guardar cambios"}
      </PressButton>
    </form>
  );
}
