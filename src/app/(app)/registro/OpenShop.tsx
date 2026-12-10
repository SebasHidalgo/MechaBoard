"use client";

import { useActionState, useState } from "react";
import { useKept } from "@/components/kept-form";
import { Button } from "@/components/ui/button";
import { AnswerToast, ToastGone } from "@/components/ui/toast";
import { refusalToast } from "@/lib/answer";
import { cantonLabel } from "@/lib/costa-rica";
import { staleSafe } from "@/lib/stale-action";
import { AuthFrame } from "../AuthFrame";
import {
  SHOP_FIELDS,
  ShopFields,
  type ShopField,
  type ShopValues,
  useAnswerKey,
} from "../ShopFields";
import { Steps } from "./Steps";
import { openRegisteredShop } from "./actions";

// Su taller: the scene's board card takes the name and the canton as they are typed.
export function OpenShop({
  formToken,
  token,
  next,
  shopName,
  title,
  lead,
  steps,
  footer,
}: {
  formToken: string;
  token: string | null;
  next: string | null;
  // The name the invitation brought; the person may correct it.
  shopName: string;
  title: string;
  lead: React.ReactNode;
  steps: string[];
  footer: React.ReactNode;
}) {
  const [state, action, pending] = useActionState(
    staleSafe(openRegisteredShop),
    useKept().answer,
  );
  const answer = useAnswerKey(state);
  const sent = state?.ok === false ? state.values : undefined;
  const defaults: ShopValues = {
    name: sent?.name ?? shopName,
    province: sent?.province ?? "",
    canton: sent?.canton ?? "",
    phone: sent?.phone ?? "",
  };
  const [sign, setSign] = useState({
    for: state,
    name: defaults.name,
    canton: defaults.canton,
  });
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
  const refused = refusalToast(state, SHOP_FIELDS);
  const named = sign.name.trim();

  return (
    <AuthFrame
      scene={{
        step: "crear",
        name: sign.name,
        where: sign.canton ? cantonLabel(sign.canton) : "",
      }}
      title={title}
      lead={
        <>
          {lead}
          <Steps labels={steps} current={steps.length - 1} />
        </>
      }
    >
      {refused ? (
        <AnswerToast {...refused} id="registro" stamp={state} />
      ) : (
        state?.ok === false && <ToastGone id="registro" stamp={state} />
      )}
      <form action={action} className="grid gap-5" noValidate>
        <input type="hidden" name="formToken" value={formToken} />
        {token && <input type="hidden" name="token" value={token} />}
        {next && <input type="hidden" name="next" value={next} />}
        {/* Locked while the answer is on its way, so it never overwrites a later correction. */}
        <fieldset disabled={pending} className="grid min-w-0 gap-5">
          <ShopFields
            key={answer}
            defaults={defaults}
            error={error}
            onEdit={edit}
          />
        </fieldset>
        <Button
          type="submit"
          size="lg"
          className="w-full min-w-0"
          disabled={pending}
        >
          <span className="min-w-0 truncate">
            {pending
              ? "Abriendo…"
              : named
                ? `Abrir ${named}`
                : "Abrir el taller"}
          </span>
        </Button>
      </form>
      {footer}
    </AuthFrame>
  );
}
