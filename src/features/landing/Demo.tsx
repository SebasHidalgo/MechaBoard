"use client";

import {
  startTransition,
  useActionState,
  useEffect,
  useRef,
  useState,
} from "react";
import { requestPilot } from "@/app/(marketing)/actions";
import { CircleCheck } from "lucide-react";
import { AnswerToast, ToastGone } from "@/components/ui/toast";
import { refusalToast } from "@/lib/answer";
import { staleSafe } from "@/lib/stale-action";
import { Button } from "@/components/ui/button";
import { brand } from "@/lib/brand";
import {
  HONEYPOT,
  MECHANICS,
  INVITE_STEP,
  NEXT_STEP,
  PILOT_FIELDS,
  SUCCESS,
  fieldErrors,
  fieldsFromCodes,
  pilotSchema,
  type FieldErrors,
} from "@/lib/pilot";
import type { ActionResult } from "@/shared/result";
import { useScrub } from "./useScrub";

// The form's own word on a field; before it has one, the server's from a send made before the scripts.
function Err({
  name,
  errors,
  before,
}: {
  name: keyof FieldErrors;
  errors: FieldErrors;
  before?: React.ReactNode;
}) {
  if (!errors[name]) return before ?? null;
  return (
    <span id={`err-${name}`} className="err">
      {errors[name]}
    </span>
  );
}

// The server's pieces: the one-time token's input (docs/forms.md), and the answers to a send without scripts.
export function Demo({
  formToken,
  sentBefore,
  errorsBefore,
}: {
  formToken: React.ReactNode;
  sentBefore: React.ReactNode;
  errorsBefore: Partial<Record<keyof FieldErrors, React.ReactNode>>;
}) {
  const [state, action, pending] = useActionState<
    ActionResult | null,
    FormData
  >(staleSafe(requestPilot), null);
  const [errors, setErrors] = useState<FieldErrors>({});
  // Always described by its message's slot: before the scripts, the server's message fills it.
  const invalid = (name: keyof FieldErrors) => ({
    "aria-describedby": `err-${name}`,
    ...(errors[name] && { "aria-invalid": true }),
  });
  const panel = useRef<HTMLDivElement>(null);
  const sent = state?.ok === true;

  // The server has the last word on each field.
  const [seen, setSeen] = useState(state);
  if (seen !== state) {
    setSeen(state);
    if (state?.ok === false && state.fieldErrors)
      setErrors(state.fieldErrors as FieldErrors);
  }
  useEffect(() => {
    if (sent) panel.current?.focus();
  }, [sent]);
  // Once the scripts run, the fields' problems from a send made before them are the form's own.
  const [took, setTook] = useState(false);
  const codes = useRef<string | null>(null);
  useEffect(() => {
    const url = new URL(window.location.href);
    // Read once: an effect run again (React's dev checks) finds the address already clean.
    codes.current ??= url.searchParams.get("campos") ?? "";
    const before = fieldsFromCodes(codes.current);
    // The address drops them: a reload or a copied link never shows them again.
    if (url.searchParams.has("campos")) {
      url.searchParams.delete("campos");
      window.history.replaceState(null, "", url);
    }
    startTransition(() => {
      setErrors(before);
      setTook(true);
    });
  }, []);
  const before = (name: keyof FieldErrors) =>
    took ? null : errorsBefore[name];
  // The answer to the hero's question opens up as it arrives.
  const ref = useScrub<HTMLElement>(
    (el, p) => el.style.setProperty("--d", Math.min(1, p * 1.6).toFixed(4)),
    { start: "top bottom", end: "center center" },
  );

  const refused = refusalToast(state, PILOT_FIELDS);
  // Before the scripts, a refused form is the server's page: it fills in what was sent.
  const sentValues = state?.ok === false ? state.values : undefined;

  return (
    <section ref={ref} className="demo" aria-labelledby="demo-title">
      {refused ? (
        <AnswerToast {...refused} id="piloto" stamp={state} />
      ) : (
        state?.ok === false && <ToastGone id="piloto" stamp={state} />
      )}
      {sent && (
        <AnswerToast
          variant="success"
          text={SUCCESS}
          id="piloto"
          stamp={state}
        />
      )}
      <div className="wrap">
        <h2 id="demo-title" className="answer">
          Ya está.
        </h2>
        <div className="demo-grid">
          <p className="sub max-w-120">
            {brand.name} se está construyendo junto con talleres piloto. Si
            quiere probarlo con los carros de su taller y decirnos qué le falta,
            déjenos sus datos.
          </p>
          {sent ? (
            <div ref={panel} tabIndex={-1} className="done">
              <DoneLabel />
              <p className="h3">{NEXT_STEP}</p>
              <p className="mt-3">{INVITE_STEP}</p>
            </div>
          ) : (
            <>
              {sentBefore}
              <form
                // Without JavaScript the browser posts to the action; data never goes in the URL.
                action={action}
                className="form"
                noValidate
                onInputCapture={(e) => {
                  const t = e.target as HTMLInputElement;
                  const name = t.name as keyof FieldErrors;
                  if (!errors[name]) return;
                  const r = pilotSchema.safeParse(
                    Object.fromEntries(new FormData(t.form!)),
                  );
                  if (r.success || !fieldErrors(r.error)[name])
                    setErrors((prev) => {
                      const next = { ...prev };
                      delete next[name];
                      return next;
                    });
                }}
                onSubmit={(e) => {
                  // Same rules as the server: every error at once, focus on the first.
                  const form = e.currentTarget;
                  const r = pilotSchema.safeParse(
                    Object.fromEntries(new FormData(form)),
                  );
                  // Sent by hand: a <form action> would clear the fields even when the server refuses.
                  e.preventDefault();
                  if (r.success) {
                    setErrors({});
                    const data = new FormData(form);
                    startTransition(() => action(data));
                    return;
                  }
                  const bad = fieldErrors(r.error);
                  setErrors(bad);
                  form
                    .querySelector<HTMLElement>(
                      `[name="${Object.keys(bad)[0]}"]`,
                    )
                    ?.focus();
                }}
              >
                {formToken}
                <div className="hp" aria-hidden="true">
                  <label>
                    Deje este campo vacío
                    <input
                      name={HONEYPOT}
                      tabIndex={-1}
                      autoComplete="off"
                      defaultValue=""
                    />
                  </label>
                </div>
                <label>
                  <span>Su nombre</span>
                  <input
                    name="nombre"
                    defaultValue={sentValues?.nombre}
                    autoComplete="name"
                    maxLength={80}
                    required
                    {...invalid("nombre")}
                  />
                  <Err
                    name="nombre"
                    errors={errors}
                    before={before("nombre")}
                  />
                </label>
                <label>
                  <span>Nombre del taller</span>
                  <input
                    name="taller"
                    defaultValue={sentValues?.taller}
                    autoComplete="organization"
                    maxLength={120}
                    required
                    {...invalid("taller")}
                  />
                  <Err
                    name="taller"
                    errors={errors}
                    before={before("taller")}
                  />
                </label>
                <label>
                  <span>
                    WhatsApp <small className="font-normal">(8 dígitos)</small>
                  </span>
                  <input
                    name="whatsapp"
                    defaultValue={sentValues?.whatsapp}
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    required
                    {...invalid("whatsapp")}
                  />
                  <Err
                    name="whatsapp"
                    errors={errors}
                    before={before("whatsapp")}
                  />
                </label>
                <label>
                  <span>Mecánicos en el taller</span>
                  <select
                    name="mecanicos"
                    defaultValue={sentValues?.mecanicos ?? ""}
                    required
                    {...invalid("mecanicos")}
                  >
                    <option value="" disabled>
                      Elija una opción
                    </option>
                    {MECHANICS.map((m) => (
                      <option key={m.value} value={m.value}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                  <Err
                    name="mecanicos"
                    errors={errors}
                    before={before("mecanicos")}
                  />
                </label>
                <div className="form-full grid gap-1">
                  <label className="consent">
                    <input
                      type="checkbox"
                      name="consentimiento"
                      value="si"
                      defaultChecked={sentValues?.consentimiento === "si"}
                      required
                      {...invalid("consentimiento")}
                    />
                    <span>
                      Acepto que {brand.name} use estos datos solo para
                      contactarme sobre el programa piloto, según el{" "}
                      <a href="/privacidad">aviso de privacidad</a>.
                    </span>
                  </label>
                  <Err
                    name="consentimiento"
                    errors={errors}
                    before={before("consentimiento")}
                  />
                </div>
                <Button
                  type="submit"
                  variant="ink"
                  size="lg"
                  disabled={pending}
                >
                  {pending ? "Enviando…" : "Quiero ser taller piloto"}
                </Button>
              </form>
            </>
          )}
        </div>
      </div>
    </section>
  );
}

// The board's "Listo": green, its check, and the word.
export function DoneLabel() {
  return (
    <p className="mb-3 inline-flex items-center gap-2 rounded-chip bg-success px-2.5 py-1 text-app-label font-bold text-success-ink">
      <CircleCheck aria-hidden="true" strokeWidth={2.5} className="size-5" />
      Listo
    </p>
  );
}
