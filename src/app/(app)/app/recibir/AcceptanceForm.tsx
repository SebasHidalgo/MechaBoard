"use client";

import { ArrowLeft, Check } from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";
import {
  useActionState,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useKept } from "@/components/kept-form";
import { Button, buttonVariants } from "@/components/ui/button";
import { groupLegendClass, legendClass } from "@/components/ui/field";
import { FieldError } from "@/components/ui/field-error";
import { Input } from "@/components/ui/input";
import { AnswerToast, ToastGone } from "@/components/ui/toast";
import {
  ACCEPTED_BY_MAX,
  hourShown,
  OTHER_TIME,
  PROMISE_DAYS,
  PROMISE_HOURS,
  REVIEW_AGAIN,
  type ReviewCause,
  reviewChange,
} from "@/lib/acceptance";
import { refusalToast } from "@/lib/answer";
import { staleSafe } from "@/lib/stale-action";
import { useFieldErrors } from "@/lib/use-field-errors";
import { useHydrated } from "@/lib/use-hydrated";
import { cn } from "@/lib/utils";
import { ActionBar } from "./ActionBar";
import { receiveReceptionAction } from "./actions";
import { holdAccepting, sentTyped } from "./carried";

// A choice clears the problem of the field that goes with it.
const LINKED = {
  day: ["date"],
  date: ["day"],
  time: ["otherTime"],
  otherTime: ["time"],
};
const SHOWN = ["day", "date", "time", "otherTime", "agreed", "acceptedBy"];

// A radio drawn as a chip: ink once chosen, the keyboard's ring around the whole of it; before the scripts too.
const chip =
  "flex cursor-pointer items-center justify-center rounded-control border-2 border-border-field bg-surface-raised px-3 text-center font-bold transition-colors duration-(--duration-fast) ease-standard select-none hover:border-border-strong has-checked:border-border-strong has-checked:bg-surface-inverse has-checked:text-ink-inverse has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus";

// The promise in words, for the page drawn again once someone else received the vehicle.
function promiseIn(form: HTMLFormElement | null) {
  const get = (name: string) => {
    const f = form?.elements.namedItem(name);
    if (f instanceof RadioNodeList) return f.value;
    return f instanceof HTMLInputElement ? f.value : "";
  };
  const day = get("day");
  const time = get("time") === OTHER_TIME ? get("otherTime") : get("time");
  const words = [
    day === "fecha"
      ? get("date")
      : PROMISE_DAYS.find((d) => d.value === day)?.label,
    /^[0-9]{2}:[0-9]{2}$/.test(time) ? hourShown(time) : "",
  ];
  return words.filter(Boolean).join(", ");
}

// Step 8 (docs/f2.md, R8, R14; F2-H): the promise, the text the customer accepts at the counter, and «Recibir».
export function AcceptanceForm({
  shopId,
  receptionId,
  reviewed,
  formToken,
  today,
  terms,
  names,
  backHref,
  summary,
}: {
  shopId: string;
  receptionId: string;
  // What the customer reviews, as the box's value: a change to it asks to review it again (reviewedOf).
  reviewed: string;
  formToken: string;
  // Costa Rica's day, YYYY-MM-DD: no date before it.
  today: string;
  // The text the customer accepts, and its version.
  terms: { version: string; text: string };
  // Who may accept: the owner first, then whoever brought it.
  names: string[];
  backHref: string;
  // What was recorded, the server's.
  summary: React.ReactNode;
}) {
  const kept = useKept();
  const [state, submit, pending] = useActionState(
    staleSafe(receiveReceptionAction),
    kept.answer,
  );
  const { errors, onChange, onPaste } = useFieldErrors(state, LINKED);
  const live = useHydrated();
  const form = useRef<HTMLFormElement>(null);
  const box = useRef<HTMLInputElement>(null);
  const sent = state?.ok === false ? state.values : undefined;
  const [accepted, setAccepted] = useState(sent?.acceptedBy ?? names[0] ?? "");
  // Ticked for what the page showed before: something changed since, so the customer has not reviewed this; which, said.
  const [stale, setStale] = useState<ReviewCause | null>(null);
  const shown = useRef(reviewed);
  useLayoutEffect(() => {
    const cause = reviewChange(shown.current, reviewed);
    if (!cause) return;
    shown.current = reviewed;
    if (box.current?.checked) {
      box.current.checked = false;
      setStale(cause);
    }
  }, [reviewed]);
  const refused = refusalToast(state, SHOWN);
  const hold = () =>
    holdAccepting(receptionId, {
      promise: promiseIn(form.current),
      acceptedBy: accepted,
    });
  useEffect(hold);

  const said = (name: string) =>
    errors[name] && (
      <FieldError id={`${name}-error`}>{errors[name]}</FieldError>
    );
  const invalid = (name: string, hint?: string) => ({
    "aria-invalid": errors[name] ? true : undefined,
    "aria-describedby":
      [errors[name] && `${name}-error`, hint].filter(Boolean).join(" ") ||
      undefined,
  });
  const agreedProblem =
    errors.agreed ?? (stale ? REVIEW_AGAIN[stale] : undefined);
  const name = (value: string) => {
    const f = form.current?.elements.namedItem("acceptedBy");
    if (!(f instanceof HTMLInputElement)) return;
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )?.set?.call(f, value);
    f.dispatchEvent(new Event("input", { bubbles: true }));
  };

  return (
    <form
      ref={form}
      action={submit}
      onInput={(e) => {
        onChange(e);
        hold();
      }}
      onChange={onChange}
      onPaste={onPaste}
      onSubmit={() => sentTyped(receptionId)}
      className="grid gap-7"
    >
      {refused ? (
        <AnswerToast {...refused} id="recibir" stamp={state} />
      ) : (
        state?.ok === false && <ToastGone id="recibir" stamp={state} />
      )}
      <input type="hidden" name="shopId" value={shopId} />
      <input type="hidden" name="receptionId" value={receptionId} />
      <input type="hidden" name="formToken" value={formToken} />

      <fieldset disabled={pending} className="group/promise grid gap-3">
        <legend className={groupLegendClass}>Se lo promete para</legend>
        <div
          role="radiogroup"
          aria-label="Día"
          {...invalid("day")}
          className="flex flex-wrap gap-2"
        >
          {/* Each as wide as its words, then the row shared: «Elegir fecha» on one line at 360 px. */}
          {PROMISE_DAYS.map((d) => (
            <label
              key={d.value}
              className={cn(chip, "min-h-tap-lg flex-auto whitespace-nowrap")}
            >
              <input
                type="radio"
                name="day"
                value={d.value}
                defaultChecked={sent?.day === d.value}
                className="sr-only"
              />
              {d.label}
            </label>
          ))}
        </div>
        {said("day")}
        {/* Shown while «Elegir fecha» is chosen, before the scripts too; a problem shows it whatever is chosen. */}
        <div
          className={cn(
            "gap-1.5 sm:max-w-72",
            errors.date
              ? "grid"
              : "hidden group-has-[input[name=day][value=fecha]:checked]/promise:grid",
          )}
        >
          <label htmlFor="date" className="text-app-label font-bold">
            Fecha
          </label>
          <Input
            id="date"
            name="date"
            type="date"
            min={today}
            defaultValue={sent?.date ?? ""}
            className="numeric"
            {...invalid("date")}
          />
          {said("date")}
        </div>
        <div
          role="radiogroup"
          aria-label="Hora"
          {...invalid("time")}
          className="mt-2 flex flex-wrap gap-2"
        >
          {PROMISE_HOURS.map((h) => (
            <label key={h} className={cn(chip, "min-h-tap numeric")}>
              <input
                type="radio"
                name="time"
                value={h}
                defaultChecked={sent?.time === h}
                className="sr-only"
              />
              {hourShown(h)}
            </label>
          ))}
          <label className={cn(chip, "min-h-tap")}>
            <input
              type="radio"
              name="time"
              value={OTHER_TIME}
              defaultChecked={sent?.time === OTHER_TIME}
              className="sr-only"
            />
            Otra hora
          </label>
        </div>
        {said("time")}
        <div
          className={cn(
            "gap-1.5 sm:max-w-56",
            errors.otherTime
              ? "grid"
              : "hidden group-has-[input[name=time][value=otra]:checked]/promise:grid",
          )}
        >
          <label htmlFor="otherTime" className="text-app-label font-bold">
            Hora exacta
          </label>
          <Input
            id="otherTime"
            name="otherTime"
            type="time"
            defaultValue={sent?.otherTime ?? ""}
            className="numeric"
            {...invalid("otherTime")}
          />
          {said("otherTime")}
        </div>
      </fieldset>

      <section aria-labelledby="lo-anotado" className="grid gap-3">
        <h3
          id="lo-anotado"
          className="font-display text-app-heading font-extrabold"
        >
          Lo anotado
        </h3>
        {summary}
      </section>

      <fieldset
        disabled={pending}
        className="grid gap-4 rounded-control border-2 border-border-strong bg-surface-paper p-4 sm:p-5"
      >
        <legend className="px-1 font-display text-app-heading font-extrabold">
          Aceptación
        </legend>
        <div className="grid gap-1.5">
          <p id="terms" className="break-words">
            {terms.text}
          </p>
          <p className="numeric text-app-meta text-ink-muted">
            Texto de aceptación, versión {terms.version}
          </p>
        </div>
        <div className="grid gap-1.5">
          <label className="group/agreed flex min-h-tap-lg cursor-pointer items-center gap-3 rounded-control border-2 border-border-strong bg-surface-raised px-4 py-2 has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus has-aria-invalid:border-danger has-aria-invalid:bg-danger-soft">
            <input
              ref={box}
              type="checkbox"
              name="agreed"
              // What it was ticked for: a kept draft brings it back only for the same.
              value={reviewed}
              defaultChecked={sent?.agreed === reviewed}
              onChange={() => setStale(null)}
              aria-invalid={agreedProblem ? true : undefined}
              aria-describedby={[agreedProblem && "agreed-error", "terms"]
                .filter(Boolean)
                .join(" ")}
              className="sr-only"
            />
            <span
              aria-hidden="true"
              className="grid size-6.5 shrink-0 place-items-center rounded-plate border-2 border-border-strong bg-surface-raised text-ink-inverse group-has-checked/agreed:bg-surface-inverse"
            >
              <Check
                weight="bold"
                className="size-4.5 opacity-0 group-has-checked/agreed:opacity-100"
              />
            </span>
            <span className="font-bold">
              El cliente revisó y está de acuerdo
            </span>
          </label>
          {agreedProblem && (
            <FieldError id="agreed-error">{agreedProblem}</FieldError>
          )}
        </div>
        <div className="grid gap-1.5">
          <label htmlFor="acceptedBy" className="text-app-label font-bold">
            Nombre de quien acepta
          </label>
          <Input
            id="acceptedBy"
            name="acceptedBy"
            autoComplete="off"
            autoCapitalize="words"
            defaultValue={accepted}
            maxLength={ACCEPTED_BY_MAX}
            onChange={(e) => setAccepted(e.currentTarget.value)}
            {...invalid("acceptedBy")}
          />
          {said("acceptedBy")}
          {live && names.length > 1 && (
            <fieldset className="mt-1 grid gap-2">
              <legend className={legendClass}>O toque quién es</legend>
              <div className="flex flex-wrap gap-2">
                {names.map((n) => (
                  <button
                    key={n}
                    type="button"
                    aria-pressed={accepted.trim() === n}
                    onClick={() => name(n)}
                    className="inline-flex min-h-tap max-w-full cursor-pointer items-center gap-1.5 rounded-pill border-2 border-border-field bg-surface-raised px-4 font-bold break-words transition-colors duration-(--duration-fast) ease-standard select-none hover:border-border-strong focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus aria-pressed:border-border-strong aria-pressed:bg-surface-inverse aria-pressed:text-ink-inverse"
                  >
                    {n}
                  </button>
                ))}
              </div>
            </fieldset>
          )}
        </div>
      </fieldset>

      <ActionBar>
        <Link
          href={backHref}
          className={buttonVariants({
            variant: "outline",
            size: "lg",
            className: "px-5",
          })}
        >
          <ArrowLeft aria-hidden="true" weight="bold" />
          Atrás
        </Link>
        <Button
          type="submit"
          size="lg"
          disabled={pending}
          aria-busy={pending || undefined}
          className="flex-1"
        >
          {!pending && <Check aria-hidden="true" weight="bold" />}
          {pending ? "Recibiendo…" : "Recibir"}
        </Button>
      </ActionBar>
    </form>
  );
}
