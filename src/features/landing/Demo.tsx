"use client";

import { useState } from "react";
import { brand } from "@/lib/brand";
import { useScrub } from "./useScrub";

export function Demo() {
  const [sent, setSent] = useState<string | null>(null);
  // The answer to the hero's question opens up as it arrives.
  const ref = useScrub<HTMLElement>(
    (el, p) => el.style.setProperty("--d", Math.min(1, p * 1.6).toFixed(4)),
    { start: "top bottom", end: "center center" },
  );

  return (
    <section
      ref={ref}
      id="demo"
      className="lc-demo"
      aria-labelledby="lc-demo-title"
    >
      <div className="lc-wrap">
        <h2 id="lc-demo-title" className="lc-answer">
          Ya está.
        </h2>
        <div className="lc-demo-grid">
          <p className="lc-sub max-w-[30rem]">
            {brand.name} se está construyendo junto con talleres piloto. Si
            quiere probarlo con los carros de su taller y decirnos qué le falta,
            déjenos sus datos.
          </p>
          {sent ? (
            <div className="lc-done" role="status">
              <p className="lc-h3">Este formulario aún no está conectado.</p>
              <p className="mt-2">
                {sent ? `Gracias, ${sent}. ` : ""}Sus datos no se enviaron ni se
                guardaron en ningún lado.
              </p>
              <button
                type="button"
                className="lc-btn mt-4"
                onClick={() => setSent(null)}
              >
                Volver al formulario
              </button>
            </div>
          ) : (
            <form
              className="lc-form"
              onInvalidCapture={(e) => {
                const f = e.target as HTMLInputElement;
                f.setCustomValidity(
                  f.validity.valueMissing
                    ? "Complete este campo."
                    : "Escriba los 8 dígitos de su WhatsApp.",
                );
              }}
              onInputCapture={(e) =>
                (e.target as HTMLInputElement).setCustomValidity("")
              }
              onSubmit={(e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                setSent(String(f.get("nombre") || "").split(" ")[0] || "");
              }}
            >
              <label>
                <span>Su nombre</span>
                <input name="nombre" autoComplete="name" required />
              </label>
              <label>
                <span>Nombre del taller</span>
                <input name="taller" autoComplete="organization" required />
              </label>
              <label>
                <span>WhatsApp</span>
                <input
                  name="whatsapp"
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  pattern="(\+?506[ \-]?)?[0-9]{4}[ \-]?[0-9]{4}"
                  required
                />
              </label>
              <label>
                <span>Mecánicos en el taller</span>
                <select name="mecanicos" defaultValue="3-5">
                  <option value="1-2">1 a 2</option>
                  <option value="3-5">3 a 5</option>
                  <option value="6-10">6 a 10</option>
                </select>
              </label>
              <button type="submit" className="lc-btn lc-btn-lg">
                Quiero ser taller piloto
              </button>
              <p className="text-[0.9375rem] text-ink-muted sm:col-span-2">
                Aún no está conectado: por ahora no envía ni guarda datos.
              </p>
            </form>
          )}
        </div>
      </div>
    </section>
  );
}
