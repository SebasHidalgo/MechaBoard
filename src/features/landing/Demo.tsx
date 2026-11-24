"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { brand } from "@/lib/brand";
import { useScrub } from "./useScrub";

// At least one non-space character.
const HAS_TEXT = String.raw`.*\S.*`;

const MESSAGES: Record<string, string> = {
  nombre: "Escriba su nombre.",
  taller: "Escriba el nombre de su taller.",
  whatsapp: "Escriba los 8 dígitos de su celular, con o sin guion.",
  mecanicos: "Elija cuántos mecánicos trabajan en su taller.",
};
// Fixed lines in Costa Rica start with 2 or 4; they have no WhatsApp.
const LANDLINE = /^(\(?\+?506\)?[ -]?)?[24]\d{3}[ -]?\d{4}$/;
const LANDLINE_MSG =
  "Ese número es fijo. El piloto se coordina por WhatsApp, así que necesitamos un celular: 8 dígitos que empiezan con 5, 6, 7 u 8.";
const messageFor = (el: HTMLInputElement) =>
  el.name === "whatsapp" && LANDLINE.test(el.value.trim())
    ? LANDLINE_MSG
    : MESSAGES[el.name];

function Err({
  name,
  errors,
}: {
  name: string;
  errors: Record<string, string>;
}) {
  if (!errors[name]) return null;
  return (
    <span id={`err-${name}`} className="err">
      {errors[name]}
    </span>
  );
}

export function Demo() {
  const [sent, setSent] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const invalid = (name: string) =>
    errors[name]
      ? { "aria-invalid": true, "aria-describedby": `err-${name}` }
      : {};
  const panel = useRef<HTMLDivElement>(null);
  const first = useRef<HTMLInputElement>(null);
  const shown = useRef(false);
  // Focus follows the swap: to the notice, then back to the first field.
  useEffect(() => {
    if (sent !== null) {
      shown.current = true;
      panel.current?.focus();
    } else if (shown.current) first.current?.focus();
  }, [sent]);
  // The answer to the hero's question opens up as it arrives.
  const ref = useScrub<HTMLElement>(
    (el, p) => el.style.setProperty("--d", Math.min(1, p * 1.6).toFixed(4)),
    { start: "top bottom", end: "center center" },
  );

  return (
    <section ref={ref} id="demo" className="demo" aria-labelledby="demo-title">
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
          {sent !== null && (
            <div ref={panel} tabIndex={-1} className="done" role="status">
              <p className="h3">Este formulario aún no está conectado.</p>
              <p className="mt-2">
                {sent ? `Gracias, ${sent}. ` : ""}Sus datos no se enviaron ni se
                guardaron en ningún lado.
              </p>
              <Button
                type="button"
                variant="ink"
                className="mt-4"
                onClick={() => setSent(null)}
              >
                Volver al formulario
              </Button>
            </div>
          )}
          {/* Kept mounted so going back keeps what was typed. */}
          <form
            hidden={sent !== null}
            className="form"
            noValidate
            onInputCapture={(e) => {
              const t = e.target as HTMLInputElement;
              if (errors[t.name] && t.checkValidity())
                setErrors((prev) => {
                  const next = { ...prev };
                  delete next[t.name];
                  return next;
                });
            }}
            onSubmit={(e) => {
              e.preventDefault();
              // Inline errors for every field at once; focus goes to the first.
              const form = e.currentTarget;
              const bad: Record<string, string> = {};
              for (const el of form.querySelectorAll<HTMLInputElement>(
                "input, select",
              ))
                if (!el.checkValidity()) bad[el.name] = messageFor(el);
              setErrors(bad);
              const firstBad = form.querySelector<HTMLElement>(":invalid");
              if (firstBad) {
                firstBad.focus();
                return;
              }
              const f = new FormData(form);
              setSent(
                String(f.get("nombre") ?? "")
                  .trim()
                  .split(/\s+/)[0],
              );
            }}
          >
            <label>
              <span>Su nombre</span>
              <input
                ref={first}
                name="nombre"
                autoComplete="name"
                required
                pattern={HAS_TEXT}
                {...invalid("nombre")}
              />
              <Err name="nombre" errors={errors} />
            </label>
            <label>
              <span>Nombre del taller</span>
              <input
                name="taller"
                autoComplete="organization"
                required
                pattern={HAS_TEXT}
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
                pattern="(\(?\+?506\)?[ \-]?)?[5-8][0-9]{3}[ \-]?[0-9]{4}"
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
                <option value="1-2">1 a 2</option>
                <option value="3-5">3 a 5</option>
                <option value="6-10">6 a 10</option>
              </select>
              <Err name="mecanicos" errors={errors} />
            </label>
            <Button type="submit" variant="ink" size="lg">
              Quiero ser taller piloto
            </Button>
            <p className="text-[0.9375rem] text-ink-muted sm:col-span-2">
              Aún no está conectado: por ahora no envía ni guarda datos.
            </p>
          </form>
        </div>
      </div>
    </section>
  );
}
