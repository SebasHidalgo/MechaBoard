"use client";

import { ArrowLeft, ArrowRight } from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import { PageHeader } from "@/components/ui/page-header";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/components/ui/toast";
import { belongingsFrom, belongingsShown } from "@/lib/belongings";
import { damagesFrom, damagesShown } from "@/lib/damage";
import {
  FUEL_LEVELS,
  FUEL_UNREADABLE,
  GONE_PAGE,
  ODOMETER_UNREADABLE,
  receptionHref,
  stepHref,
} from "@/lib/reception";
import {
  FIELD_NAMES,
  isFormStep,
  sameStep,
  shownValue,
  STEP_FIELDS,
} from "@/lib/step-values";
import { answered } from "@/lib/use-action";
import { useAsksToLeave } from "@/lib/use-asks-to-leave";
import { ActionBar } from "./ActionBar";
import { restartReceptionAction } from "./actions";
import { carryTyped, heardLate, heldTyped } from "./carried";

// A step whose draft was discarded or received while someone typed in it (F2-F3, F2-H; docs/realtime.md): what they typed stays, to copy or to start again.
export function ReceptionGone({
  shopId,
  receptionId,
  step,
  how,
  formToken,
}: {
  shopId: string;
  receptionId: string;
  step: number;
  how: "discarded" | "received";
  formToken: string;
}) {
  const router = useRouter();
  const uid = useId();
  const [pending, start] = useTransition();
  // Read once, as the page is drawn again: what the step's form held then, if it differs from what was saved.
  const [typed] = useState(() => {
    const t = heldTyped(receptionId);
    if (!t || t.step !== step || !isFormStep(step)) return null;
    // Only erased text is nothing to copy.
    const kept = STEP_FIELDS[step].some((f) => t.values[f].trim());
    return !kept || sameStep(step, t.values, t.saved) ? null : { ...t, step };
  });
  // The text is in this tab's memory alone: «Recargar» after a deploy, or a closed tab, asks first.
  useAsksToLeave(!!typed);
  // Its first send's token stays until a draft is opened (docs/forms.md): that draft's own signal draws this page again, with another.
  const sentToken = useRef<string>(undefined);
  // This page says what happened: the step's last refusal is about nothing here.
  useEffect(() => toast.dismiss("recepcion"), []);
  // Nothing typed: Recibir says it is gone, or the received reception shows itself.
  useEffect(() => {
    if (typed) return;
    const said = heardLate(receptionId) ?? "recepcion-recibida";
    router.replace(
      how === "received"
        ? `${receptionHref(receptionId)}?aviso=${said}`
        : GONE_PAGE,
    );
  }, [typed, router, how, receptionId]);

  const back = (
    <Link
      href="/app/recibir"
      className={buttonVariants({ variant: "outline", size: "lg" })}
    >
      <ArrowLeft aria-hidden="true" weight="bold" />
      Recibir
    </Link>
  );
  const see = how === "received" && (
    <Link
      href={receptionHref(receptionId)}
      className={buttonVariants({ size: "lg", className: "flex-1" })}
    >
      Ver la recepción
      <ArrowRight aria-hidden="true" weight="bold" />
    </Link>
  );
  const told = (
    <>
      <PageHeader
        title={
          how === "received"
            ? "Esta recepción ya se recibió"
            : "Esta recepción ya no está"
        }
      />
      <Notice
        tone="warning"
        title={
          how === "received"
            ? "La terminaron de recibir mientras usted la tenía abierta"
            : "La descartaron mientras usted escribía"
        }
      >
        {how === "received"
          ? "Lo que usted escribió no se guardó, pero sigue aquí para copiarlo."
          : "Lo que usted escribió no se guardó, pero sigue aquí: cópielo, o empiece otra recepción con esto."}
      </Notice>
    </>
  );
  if (!typed)
    return (
      <div className="grid gap-6">
        {how === "received" ? (
          <Notice tone="info" title="Esta recepción ya se recibió">
            La terminaron de recibir mientras usted la tenía abierta.
          </Notice>
        ) : (
          <Notice tone="warning" title="Esta recepción ya no está">
            La descartaron, o pasó 7 días sin cambios.
          </Notice>
        )}
        <div className="flex flex-wrap gap-2">
          {back}
          {see}
        </div>
      </div>
    );

  const restart = () =>
    start(async () => {
      const form = new FormData();
      form.set("shopId", shopId);
      form.set("vehicleId", typed.vehicleId);
      form.set("step", String(step));
      form.set("formToken", (sentToken.current ??= formToken));
      const answer = await answered(() => restartReceptionAction(form));
      if (!answer.ok) return;
      sentToken.current = undefined;
      const { id, step: reached } = answer.data;
      const at = reached + 1;
      // Its step may come later (the owner was erased): the text waits for it in this tab.
      carryTyped(id, step, typed.values);
      // Or after the report's step, which is required and never carried (F2-H3).
      if (at !== step)
        toast.info(
          at === 2
            ? "Primero elija el cliente: lo que escribió vuelve en su paso."
            : "Primero anote lo que reporta el cliente: lo que escribió vuelve en su paso.",
        );
      router.push(stepHref(id, at));
    });

  const fields = STEP_FIELDS[typed.step].filter((f) => typed.values[f].trim());
  const fuel = FUEL_LEVELS.find((f) => String(f.value) === typed.values.fuel);
  // The marks and the belongings in words, a line each.
  const lists: Partial<Record<string, string>> = {
    damages: damagesShown(damagesFrom(typed.values.damages)),
    belongings: belongingsShown(belongingsFrom(typed.values.belongings)),
  };
  return (
    <div className="grid gap-6 md:gap-8">
      {told}
      <section aria-label="Lo que usted escribió" className="grid gap-6">
        {fields.map((f) => (
          <div key={f} className="grid gap-1.5">
            <label htmlFor={`${uid}-${f}`} className="text-app-label font-bold">
              {FIELD_NAMES[f]}
            </label>
            {lists[f] !== undefined ? (
              <Textarea
                id={`${uid}-${f}`}
                readOnly
                rows={lists[f].split("\n").length + 1}
                defaultValue={lists[f]}
              />
            ) : f === "reported" || f === "belongingsNote" ? (
              <Textarea
                id={`${uid}-${f}`}
                readOnly
                rows={f === "reported" ? 5 : 3}
                defaultValue={typed.values[f]}
              />
            ) : f === "fuel" ? (
              <Input
                id={`${uid}-${f}`}
                readOnly
                defaultValue={fuel?.name ?? ""}
              />
            ) : f === ODOMETER_UNREADABLE || f === FUEL_UNREADABLE ? (
              <Input
                id={`${uid}-${f}`}
                readOnly
                defaultValue={shownValue(f, typed.values[f])}
                className="sm:max-w-md"
              />
            ) : (
              <Input
                id={`${uid}-${f}`}
                readOnly
                defaultValue={typed.values[f]}
                className="sm:max-w-md"
              />
            )}
          </div>
        ))}
      </section>
      <ActionBar>
        {back}
        {see}
        {how === "discarded" && (
          <Button
            type="button"
            size="lg"
            onClick={restart}
            pending={pending}
            className="flex-1"
          >
            {pending ? "Empezando…" : "Empezar otra con esto"}
            {!pending && <ArrowRight aria-hidden="true" weight="bold" />}
          </Button>
        )}
      </ActionBar>
    </div>
  );
}
