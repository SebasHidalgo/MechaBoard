"use client";

import {
  startTransition,
  useActionState,
  useEffect,
  useRef,
  useState,
} from "react";
import { requestPilot } from "@/app/(marketing)/actions";
import { StaleReload } from "@/components/ui/stale-reload";
import { staleSafe } from "@/lib/stale-action";
import { Button } from "@/components/ui/button";
import { brand } from "@/lib/brand";
import {
  HONEYPOT,
  MECHANICS,
  SUCCESS,
  fieldErrors,
  pilotSchema,
  type FieldErrors,
} from "@/lib/pilot";
import type { ActionResult } from "@/shared/result";
import { useScrub } from "./useScrub";

function Err({
  name,
  errors,
}: {
  name: keyof FieldErrors;
  errors: FieldErrors;
}) {
  if (!errors[name]) return null;
  return (
    <span id={`err-${name}`} className="err">
      {errors[name]}
    </span>
  );
}

// The server's pieces: the one-time token's input (docs/forms.md), and a thank-you after a send without scripts.
export function Demo({
  formToken,
  sentBefore,
}: {
  formToken: React.ReactNode;
  sentBefore: React.ReactNode;
}) {
  const [state, action, pending] = useActionState<
    ActionResult | null,
    FormData
  >(staleSafe(requestPilot), null);
  const [errors, setErrors] = useState<FieldErrors>({});
  const invalid = (name: keyof FieldErrors) =>
    errors[name]
      ? { "aria-invalid": true, "aria-describedby": `err-${name}` }
      : {};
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
  // The answer to the hero's question opens up as it arrives.
  const ref = useScrub<HTMLElement>(
    (el, p) => el.style.setProperty("--d", Math.min(1, p * 1.6).toFixed(4)),
    { start: "top bottom", end: "center center" },
  );

  const notice =
    state?.ok === false && !state.fieldErrors ? state.error : undefined;

  return (
    <section ref={ref} className="demo" aria-labelledby="demo-title">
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
            <div ref={panel} tabIndex={-1} className="done" role="status">
              <p className="h3">{SUCCESS}</p>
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
                    autoComplete="name"
                    maxLength={80}
                    required
                    {...invalid("nombre")}
                  />
                  <Err name="nombre" errors={errors} />
                </label>
                <label>
                  <span>Nombre del taller</span>
                  <input
                    name="taller"
                    autoComplete="organization"
                    maxLength={120}
                    required
                    {...invalid("taller")}
                  />
                  <Err name="taller" errors={errors} />
                </label>
                <label>
                  <span>
                    WhatsApp <small className="font-normal">(8 dígitos)</small>
                  </span>
                  <input
                    name="whatsapp"
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    required
                    {...invalid("whatsapp")}
                  />
                  <Err name="whatsapp" errors={errors} />
                </label>
                <label>
                  <span>Mecánicos en el taller</span>
                  <select
                    name="mecanicos"
                    defaultValue=""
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
                  <Err name="mecanicos" errors={errors} />
                </label>
                <div className="form-full grid gap-1">
                  <label className="consent">
                    <input
                      type="checkbox"
                      name="consentimiento"
                      value="si"
                      required
                      {...invalid("consentimiento")}
                    />
                    <span>
                      Acepto que {brand.name} use estos datos solo para
                      contactarme sobre el programa piloto, según el{" "}
                      <a href="/privacidad">aviso de privacidad</a>.
                    </span>
                  </label>
                  <Err name="consentimiento" errors={errors} />
                </div>
                {notice && (
                  <p className="err form-full" role="alert">
                    {notice}
                  </p>
                )}
                {state?.ok === false && state.stale && <StaleReload />}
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
