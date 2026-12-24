"use client";

import { Check } from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";
import { useActionState, useEffect, useId, useRef, useState } from "react";
import { KeptForm, useKept } from "@/components/kept-form";
import { Button } from "@/components/ui/button";
import { FieldError } from "@/components/ui/field-error";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AnswerToast, ToastGone } from "@/components/ui/toast";
import { TARGET_ROW } from "@/components/ui/trail-text";
import { refusalToast } from "@/lib/answer";
import { staleSafe } from "@/lib/stale-action";
import { useFieldErrors } from "@/lib/use-field-errors";
import { cn } from "@/lib/utils";
import type { NameUnderReview } from "@/shared/catalog";
import type { ActionResult } from "@/shared/result";
import { reviewNameAction } from "../../../catalog-actions";
import { nameId, namesHref } from "../../../catalog-hrefs";

const ANSWER = "w-full px-2";
// A phone's three buttons have no room for it: the ink and the line above say the same.
const Given = () => (
  <Check aria-hidden="true" weight="bold" className="max-sm:hidden" />
);

// A name with its three answers, each held where it was once given; tapped again, it is undone.
export function NameRow({
  owner,
  make,
  name: n,
  answer,
  correcting,
}: {
  owner: string;
  make: string;
  name: NameUnderReview;
  // A refusal over this name posted before the scripts.
  answer: ActionResult<never> | null;
  correcting: boolean;
}) {
  const [open, setOpen] = useState(correcting);
  const opener = useRef<HTMLAnchorElement>(null);
  const [state, action, pending] = useActionState(
    staleSafe(reviewNameAction),
    correcting ? null : answer,
  );
  const refused = refusalToast(state);
  // Its address says it is open, so a reload finds what was typed (docs/forms.md, "What's kept when you leave").
  const show = (on: boolean) => {
    setOpen(on);
    window.history.replaceState(
      null,
      "",
      namesHref(make, on ? { name: n.id, correcting: true } : {}),
    );
  };
  const press = (value: "right" | "removed", label: string) => (
    <Button
      type="submit"
      name="answer"
      value={n.answer === value ? "undone" : value}
      variant={n.answer === value ? "ink" : "outline"}
      size="sm"
      aria-pressed={n.answer === value}
      aria-label={`${label}: ${n.name}`}
      pending={pending}
      className={ANSWER}
    >
      {n.answer === value && <Given />}
      {label}
    </Button>
  );
  return (
    <li
      id={nameId(n.id)}
      className={cn("grid gap-3 px-4 py-4 sm:px-5", TARGET_ROW)}
    >
      <form
        action={action}
        className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_23rem] lg:items-center lg:gap-6"
      >
        {refused && <AnswerToast {...refused} id="nombre" stamp={state} />}
        <NameFields make={make} name={n} />
        <div className="min-w-0">
          <p className="text-app-field font-bold">{n.name}</p>
          <p className="text-app-label text-ink-muted">{status(n)}</p>
        </div>
        <div className="grid grid-cols-3 gap-2">
          {press("right", "Está bien")}
          <Button
            asChild
            variant={n.answer === "corrected" ? "ink" : "outline"}
            size="sm"
            className={ANSWER}
          >
            <Link
              ref={opener}
              aria-label={`Corregir: ${n.name}`}
              href={namesHref(make, { name: n.id, correcting: !open })}
              scroll={false}
              onClick={(e) => {
                e.preventDefault();
                show(!open);
              }}
            >
              {n.answer === "corrected" && <Given />}
              Corregir
            </Link>
          </Button>
          {n.used && n.answer !== "removed" ? (
            <span className="grid min-h-tap place-items-center text-app-label font-semibold text-ink-muted">
              En uso
            </span>
          ) : (
            press("removed", "Quitar")
          )}
        </div>
      </form>
      {open && (
        <KeptForm owner={owner} name={n.id} answer={correcting ? answer : null}>
          <CorrectForm
            make={make}
            name={n}
            onDone={() => {
              show(false);
              opener.current?.focus({ preventScroll: true });
            }}
          />
        </KeptForm>
      )}
    </li>
  );
}

// A correction no deploy has put in the catalog yet: the only one undone.
const waitsOver = (n: NameUnderReview) => n.answer === "corrected" && n.waits;

function status(n: NameUnderReview) {
  if (n.back)
    return `Salió del catálogo en la última versión. Vuelve con la próxima${n.newName ? `, como «${n.newName}»` : ""}.`;
  switch (n.answer) {
    case "right":
      return "Está bien.";
    case "corrected":
      return waitsOver(n)
        ? `Pasa a ser «${n.newName}» con la próxima versión.`
        : "Corregido y publicado.";
    case "removed":
      return n.used
        ? "Sale del catálogo con la próxima versión; el vehículo que lo usa lo conserva."
        : "Sale del catálogo con la próxima versión.";
    default:
      return n.used
        ? "Sin respuesta. Un vehículo lo usa: no se puede quitar."
        : "Sin respuesta.";
  }
}

const NameFields = ({
  make,
  name,
}: {
  make: string;
  name: NameUnderReview;
}) => (
  <>
    <input type="hidden" name="make" value={make} />
    <input type="hidden" name="name" value={name.id} />
    <input type="hidden" name="shown" value={name.seq} />
  </>
);

// The name as it should read; one a vehicle has changes there too.
function CorrectForm({
  make,
  name: n,
  onDone,
}: {
  make: string;
  name: NameUnderReview;
  onDone: () => void;
}) {
  const id = useId();
  const { answer, saved } = useKept();
  const [state, action, pending] = useActionState(
    staleSafe(reviewNameAction),
    answer,
  );
  const { errors, onChange, onPaste } = useFieldErrors(state);
  const refused = refusalToast(state, ["newName"]);
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  });
  useEffect(() => {
    if (!state?.ok) return;
    saved();
    done.current();
  }, [state, saved]);
  const sent = state?.ok === false ? state.values?.newName : undefined;
  return (
    <form
      action={action}
      onInput={onChange}
      onChange={onChange}
      onPaste={onPaste}
      noValidate
      className="grid gap-3 rounded-control bg-surface-paper p-3 sm:p-4"
    >
      {refused ? (
        <AnswerToast {...refused} id="nombre" stamp={state} />
      ) : (
        state && <ToastGone id="nombre" stamp={state} />
      )}
      <NameFields make={make} name={n} />
      <div className="grid gap-1.5">
        <Label htmlFor={`${id}-name`}>Nombre correcto</Label>
        <Input
          id={`${id}-name`}
          name="newName"
          autoComplete="off"
          defaultValue={sent ?? n.newName ?? n.name}
          disabled={pending}
          maxLength={60}
          aria-invalid={errors.newName ? true : undefined}
          aria-describedby={
            [errors.newName && `${id}-error`, n.used && `${id}-used`]
              .filter(Boolean)
              .join(" ") || undefined
          }
        />
        {errors.newName && (
          <FieldError id={`${id}-error`}>{errors.newName}</FieldError>
        )}
        {n.used && (
          <p id={`${id}-used`} className="text-app-label text-ink-muted">
            Los vehículos que lo usan pasan a decir el nombre corregido.
          </p>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          type="submit"
          name="answer"
          value="corrected"
          size="sm"
          pending={pending}
        >
          Guardar el nombre
        </Button>
        {waitsOver(n) && (
          <Button
            type="submit"
            name="answer"
            value="undone"
            variant="ghost"
            size="sm"
            pending={pending}
          >
            Deshacer la corrección
          </Button>
        )}
      </div>
    </form>
  );
}
