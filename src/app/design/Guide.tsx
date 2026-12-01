"use client";

import { useState, useSyncExternalStore } from "react";
import { ArrowRightIcon, PlusIcon } from "lucide-react";
import { BoardCard } from "@/components/domain/board-card";
import { Money } from "@/components/domain/money";
import {
  ORDER_STATE_META,
  OrderStateChip,
} from "@/components/domain/order-state-chip";
import { PlateBadge } from "@/components/domain/plate-badge";
import { QuoteLine } from "@/components/domain/quote-line";
import { board } from "@/lib/sample";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Notice } from "@/components/ui/notice";
import { Toaster, toast } from "@/components/ui/toast";
import { STALE_VERSION } from "@/lib/stale-action";
import { Textarea } from "@/components/ui/textarea";
import { CONTRAST_PAIRS, contrastRatio } from "@/lib/contrast";
import { ORDER_STATES } from "@/lib/tokens";

const SWATCHES = [
  ["surface", "Superficie (página)"],
  ["surface-raised", "Superficie elevada (tarjetas, campos)"],
  ["surface-sunken", "Superficie hundida (piso)"],
  ["surface-inverse", "Superficie invertida (tinta)"],
  ["surface-chat", "Chat entrante"],
  ["surface-chat-out", "Chat saliente"],
  ["ink", "Tinta"],
  ["ink-muted", "Tinta secundaria"],
  ["accent", "Amarillo de seguridad"],
  ["border-subtle", "Borde divisor"],
  ["success", "Éxito"],
  ["danger", "Peligro"],
  ["heat", "Calor (solo 3D y decoración)"],
] as const;

const TYPE = [
  ["text-display-1", "¿Ya está?", "Display 1 · portada"],
  ["text-display-2", "Una pizarra", "Display 2 · secciones"],
  ["text-display-3", "Cotización", "Display 3 · tarjetas"],
  ["text-display-4", "Revisión técnica", "Display 4"],
] as const;

const APP_TYPE = [
  ["text-app-hero", "₡104.412", "app-hero · 32 px"],
  ["text-app-figure", "₡124.752", "app-figure · 24 px"],
  ["text-app-title", "Orden OT-0142", "app-title · 20 px"],
  ["text-app-field", "128 450 km", "app-field · 17 px"],
  ["text-app-body", "Pastillas delanteras al 10 %.", "app-body · 16 px"],
  ["text-app-label", "Kilometraje", "app-label · 14 px"],
  ["text-app-meta", "08:31 · hace 5 min", "app-meta · 13 px"],
] as const;

function ConfirmDemo() {
  const [open, setOpen] = useState<"plain" | "destructive" | "blocked" | null>(
    null,
  );
  return (
    <div className="flex flex-wrap gap-3">
      <Button
        variant="outline"
        onClick={(e) => (e.currentTarget.focus(), setOpen("plain"))}
      >
        Confirmación
      </Button>
      <Button
        variant="outline"
        onClick={(e) => (e.currentTarget.focus(), setOpen("destructive"))}
      >
        Confirmación destructiva
      </Button>
      <Button
        variant="outline"
        onClick={(e) => (e.currentTarget.focus(), setOpen("blocked"))}
      >
        Acción bloqueada
      </Button>
      <ConfirmDialog
        open={open === "plain"}
        onOpenChange={(o) => !o && setOpen(null)}
        title="¿Avisar a Carlos que el carro está listo?"
        description="Le llega un WhatsApp con el total y la hora de cierre."
        confirmLabel="Sí, avisar"
        onConfirm={async () => ({ ok: true, data: null })}
        success="Aviso enviado"
      />
      <ConfirmDialog
        open={open === "destructive"}
        onOpenChange={(o) => !o && setOpen(null)}
        title="¿Quitar a Íñigo Peña del taller?"
        description="Deja de ver el taller en cuanto confirme. Para volver, alguien tendrá que invitarle de nuevo."
        confirmLabel="Sí, quitar"
        destructive
        eyebrow="Sale del taller"
        onConfirm={async () => ({ ok: true, data: null })}
        success="Íñigo Peña ya no está en el taller."
      />
      <ConfirmDialog
        open={open === "blocked"}
        onOpenChange={(o) => !o && setOpen(null)}
        title="¿Salir de este taller?"
        confirmLabel="Sí, salir"
        destructive
        blocked="Usted es la única persona dueña del taller y no puede salir: el taller quedaría sin nadie a cargo. Primero traspáselo a otra persona."
      />
    </div>
  );
}

function Section({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-t`}
      className="border-t-4 border-border-strong py-10"
    >
      <h2 id={`${id}-t`} className="mb-6 display-tight text-display-3">
        {title}
      </h2>
      {children}
    </section>
  );
}

const noop = () => () => {};
const NAMES = [
  ...new Set(CONTRAST_PAIRS.flat().filter((x) => typeof x === "string")),
] as string[];
// Reads the live token values; empty on the server.
function tokenSnapshot() {
  const cs = getComputedStyle(document.documentElement);
  return NAMES.map((n) => `${n}=${cs.getPropertyValue(n).trim()}`).join(";");
}

function Contrast() {
  const snap = useSyncExternalStore(noop, tokenSnapshot, () => "");
  const values = new Map(
    snap ? snap.split(";").map((kv) => kv.split("=") as [string, string]) : [],
  );
  const rows = values.size
    ? CONTRAST_PAIRS.map(
        ([fg, bg, min]) =>
          [
            fg,
            bg,
            min,
            contrastRatio(values.get(fg)!, values.get(bg)!),
          ] as const,
      )
    : [];
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[36rem] numeric text-app-label">
        <thead>
          <tr className="border-b-2 border-border-strong text-left">
            <th className="py-2 pr-3">Muestra</th>
            <th className="py-2 pr-3">Primer plano</th>
            <th className="py-2 pr-3">Fondo</th>
            <th className="py-2 pr-3 text-right">Razón</th>
            <th className="py-2 text-right">Mínimo AA</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([fg, bg, min, r]) => (
            <tr key={fg + bg} className="border-b border-border-subtle">
              <td className="py-1.5 pr-3">
                <span
                  className="inline-grid min-h-8 min-w-12 place-items-center rounded-chip border border-border-subtle px-2 font-bold"
                  style={{ background: `var(${bg})`, color: `var(${fg})` }}
                >
                  Aa
                </span>
              </td>
              <td className="py-1.5 pr-3">{fg.replace("--color-", "")}</td>
              <td className="py-1.5 pr-3">{bg.replace("--color-", "")}</td>
              <td className="py-1.5 pr-3 text-right font-bold">
                {r.toFixed(2)}:1
              </td>
              <td className="py-1.5 text-right">
                {r >= min ? `≥ ${min} ✓` : `< ${min} ✗`}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Guide() {
  const [checked, setChecked] = useState(true);
  return (
    <main className="mx-auto w-full max-w-page px-gut pb-24">
      <header className="py-10">
        <p className="text-app-label font-bold tracking-widest text-ink-muted uppercase">
          Ruta de desarrollo
        </p>
        <h1 className="mt-2 display-tight text-display-2">Sistema de diseño</h1>
        <p className="mt-4 max-w-2xl text-sub text-ink-muted">
          Tokens, tipografía, colores con su contraste, componentes en todos sus
          estados y movimiento. Todo sale de <code>src/app/globals.css</code>.
        </p>
        <div className="mt-8 h-3 hazard" aria-hidden="true" />
      </header>

      <Section id="color" title="Color">
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(12rem,1fr))] gap-4">
          {SWATCHES.map(([name, label]) => (
            <li key={name} className="grid gap-2">
              <span
                className="h-16 rounded-control border-2 border-border-strong"
                style={{ background: `var(--color-${name})` }}
              />
              <span className="text-app-label font-bold">{label}</span>
              <code className="text-app-meta text-ink-muted">
                --color-{name}
              </code>
            </li>
          ))}
        </ul>
        <h3 className="mt-10 mb-4 text-app-title font-bold">
          Contraste (WCAG AA, calculado en vivo)
        </h3>
        <Contrast />
      </Section>

      <Section id="tipo" title="Tipografía">
        <p className="mb-6 max-w-2xl text-app-body text-ink-muted">
          Anybody (eje de ancho) para display y placas. Barlow para texto. El
          sitio usa pasos fluidos; la app usa pasos fijos, nunca menos de 13 px.
        </p>
        <div className="grid gap-6">
          {TYPE.map(([cls, sample, note]) => (
            <div key={cls} className="grid gap-1">
              <span className="text-app-meta text-ink-muted">{note}</span>
              <span className={`display-tight ${cls}`}>{sample}</span>
            </div>
          ))}
        </div>
        <div className="surface-app mt-10 grid gap-3 rounded-panel border-3 border-border-strong bg-surface-raised p-app-lg">
          <p className="text-app-label font-bold tracking-wider uppercase">
            Superficie app (.surface-app)
          </p>
          {APP_TYPE.map(([cls, sample, note]) => (
            <div
              key={cls}
              className="flex flex-wrap items-baseline justify-between gap-x-4 border-b border-border-subtle pb-2"
            >
              <span
                className={`${cls} ${cls.includes("hero") || cls.includes("figure") || cls.includes("title") ? "font-display font-black" : ""}`}
              >
                {sample}
              </span>
              <code className="text-app-meta text-ink-muted">{note}</code>
            </div>
          ))}
        </div>
      </Section>

      <Section id="botones" title="Botones">
        <div className="grid gap-6">
          {(["primary", "ink", "outline", "ghost", "destructive"] as const).map(
            (v) => (
              <div key={v} className="flex flex-wrap items-center gap-3">
                <code className="w-28 text-app-meta text-ink-muted">{v}</code>
                <Button variant={v}>Guardar y avisar</Button>
                <Button variant={v} size="sm">
                  <PlusIcon aria-hidden="true" /> Orden
                </Button>
                <Button variant={v} size="lg">
                  Pedir una demo <ArrowRightIcon aria-hidden="true" />
                </Button>
                <Button variant={v} size="icon" aria-label="Agregar">
                  <PlusIcon aria-hidden="true" />
                </Button>
                <Button variant={v} disabled>
                  Deshabilitado
                </Button>
              </div>
            ),
          )}
          <div className="flex flex-wrap items-center gap-3">
            <code className="w-28 text-app-meta text-ink-muted">foco</code>
            <Button
              data-demo-focus
              className="outline-3 outline-offset-3 outline-focus"
            >
              Con foco visible
            </Button>
            <div className="surface-inverse rounded-panel p-4">
              <Button
                variant="primary"
                className="outline-3 outline-offset-3 outline-focus"
              >
                Foco sobre tinta
              </Button>
            </div>
          </div>
        </div>
      </Section>

      <Section id="campos" title="Campos">
        <div className="grid max-w-3xl gap-6 sm:grid-cols-2">
          <div className="grid gap-2">
            <Label htmlFor="d-name">Nombre del cliente</Label>
            <Input id="d-name" placeholder="Carlos Mora" />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="d-km">Kilometraje</Label>
            <Input id="d-km" defaultValue="128 450" inputMode="numeric" />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="d-wa">WhatsApp</Label>
            <Input
              id="d-wa"
              defaultValue="8888-88"
              aria-invalid="true"
              aria-describedby="d-wa-err"
            />
            <p
              id="d-wa-err"
              className="text-app-label font-semibold text-danger"
            >
              Revise el número: son 8 dígitos.
            </p>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="d-off">Placa (bloqueada)</Label>
            <Input id="d-off" defaultValue="BÑT-482" disabled />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="d-sel">Mecánicos en el taller</Label>
            <Select defaultValue="3a5">
              <SelectTrigger id="d-sel">
                <SelectValue placeholder="Elija una opción" />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  <SelectLabel>Tamaño</SelectLabel>
                  <SelectItem value="1a2">1 a 2</SelectItem>
                  <SelectItem value="3a5">3 a 5</SelectItem>
                  <SelectItem value="6a10">6 a 10</SelectItem>
                  <SelectItem value="mas" disabled>
                    Más de 10
                  </SelectItem>
                </SelectGroup>
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="d-sel2">Método de pago</Label>
            <Select>
              <SelectTrigger id="d-sel2" aria-invalid="true">
                <SelectValue placeholder="Elija una opción" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="sinpe">SINPE Móvil</SelectItem>
                <SelectItem value="tarjeta">Tarjeta</SelectItem>
                <SelectItem value="efectivo">Efectivo</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-2 sm:col-span-2">
            <Label htmlFor="d-notes">Notas del diagnóstico</Label>
            <Textarea
              id="d-notes"
              defaultValue="Discos rayados. Chilla al frenar."
            />
          </div>
          <div className="grid gap-4 sm:col-span-2">
            <div className="flex min-h-tap items-center gap-3">
              <Checkbox
                id="d-c1"
                checked={checked}
                onCheckedChange={(v) => setChecked(v === true)}
              />
              <Label htmlFor="d-c1">Pastillas de freno delanteras</Label>
            </div>
            <div className="flex min-h-tap items-center gap-3">
              <Checkbox id="d-c2" />
              <Label htmlFor="d-c2">Alineado y balanceo</Label>
            </div>
            <div className="flex min-h-tap items-center gap-3">
              <Checkbox id="d-c3" aria-invalid="true" />
              <Label htmlFor="d-c3">Acepto la cotización (requerido)</Label>
            </div>
            <div className="flex min-h-tap items-center gap-3">
              <Checkbox id="d-c4" disabled defaultChecked />
              <Label htmlFor="d-c4">Revisión incluida (bloqueada)</Label>
            </div>
          </div>
        </div>
      </Section>

      <Section id="avisos" title="Avisos">
        <p className="mb-4 max-w-prose text-ink-muted">
          Una respuesta a lo que la persona pidió sale arriba, flotando. Éxito e
          información se cierran solos a los 5 segundos (se detienen mientras el
          puntero o el foco están encima); atención y error se quedan hasta que
          la persona los cierra o llega otra respuesta.
        </p>
        <div className="flex flex-wrap gap-3">
          <Button
            variant="outline"
            onClick={() => toast.success("Orden guardada.")}
          >
            Aviso de éxito
          </Button>
          <Button
            variant="outline"
            onClick={() => toast.info("Se le avisó a Carlos por WhatsApp.")}
          >
            Aviso de información
          </Button>
          <Button
            variant="outline"
            onClick={() => toast.warning("La orden BÑT-482 va atrasada.")}
          >
            Aviso de atención
          </Button>
          <Button
            variant="outline"
            onClick={() =>
              toast.error(
                "No se pudo enviar. Revise la conexión e intente de nuevo.",
              )
            }
          >
            Aviso de error
          </Button>
          <Button
            variant="outline"
            onClick={() =>
              toast.warning(STALE_VERSION, {
                id: "version-nueva",
                action: {
                  label: "Recargar",
                  run: () => window.location.reload(),
                },
              })
            }
          >
            Aviso con acción
          </Button>
        </div>
        <p className="mt-6 mb-3 max-w-prose text-ink-muted">
          Lo que no responde a una acción es parte de la página: un enlace
          vencido, una lista vacía.
        </p>
        <div className="grid max-w-xl gap-2">
          <Notice>Todavía no hay invitaciones esperando respuesta.</Notice>
          <Notice tone="success" title="Listo">
            El taller quedó a su nombre.
          </Notice>
          <Notice tone="warning" title="Enlace vencido">
            Este enlace venció. Pida uno nuevo en su taller.
          </Notice>
          <Notice tone="danger" title="Sin acceso">
            Su rol en este taller no incluye manejar al equipo.
          </Notice>
        </div>
        <Toaster />
      </Section>

      <Section id="confirmaciones" title="Confirmaciones">
        <p className="mb-4 max-w-prose text-ink-muted">
          Toda acción sensible pasa por este diálogo: hoja desde abajo en el
          teléfono, diálogo centrado en pantallas anchas, con fondo oscuro. Esc,
          el fondo y «Cancelar» lo cierran; el foco vuelve al botón que lo
          abrió. La variante destructiva se distingue por el borde, la etiqueta
          y el botón rojo.
        </p>
        <ConfirmDemo />
        <p className="mt-3 max-w-prose text-app-label text-ink-muted">
          Safari no enfoca un botón al tocarlo: quien abre el diálogo se enfoca
          a sí mismo antes de abrirlo, y así el foco tiene adónde volver.
        </p>
      </Section>

      <Section id="dominio" title="Componentes del taller">
        <h3 className="mb-4 text-app-title font-bold">Placa</h3>
        <div className="flex flex-wrap items-end gap-6">
          <PlateBadge plate="BÑT-482" size="lg" />
          <PlateBadge plate="BÑT-482" digit />
          <PlateBadge plate={board[2].plate} size="sm" />
        </div>

        <h3 className="mt-10 mb-4 text-app-title font-bold">
          Estado de la orden
        </h3>
        <div className="flex flex-wrap gap-3">
          {ORDER_STATES.map((s) => (
            <OrderStateChip key={s} state={s} />
          ))}
        </div>
        <div className="mt-3 flex flex-wrap gap-3">
          {ORDER_STATES.map((s) => (
            <OrderStateChip key={s} state={s} size="sm" />
          ))}
        </div>

        <h3 className="mt-10 mb-4 text-app-title font-bold">Dinero</h3>
        <div className="flex flex-wrap items-baseline gap-6">
          <Money
            centimos={10_441_200}
            className="font-display text-app-hero font-black"
          />
          <Money centimos={10_441_250} className="text-app-figure font-bold" />
          <Money centimos={-150_000} className="text-app-body" />
          <Money
            centimos={2_240_000}
            struck
            className="text-app-body text-ink-muted"
          />
        </div>

        <h3 className="mt-10 mb-4 text-app-title font-bold">
          Línea de cotización
        </h3>
        <ul className="surface-app max-w-xl rounded-panel border-3 border-border-strong bg-surface-raised px-app-lg py-app-sm">
          <QuoteLine
            label="Pastillas de freno delanteras"
            centimos={3_850_000}
            urgency="urgente"
            decision="aprobado"
          />
          <QuoteLine
            label="Rectificar discos delanteros"
            centimos={2_200_000}
            urgency="pronto"
            decision="aprobado"
          />
          <QuoteLine
            label="Cambio de aceite y filtro"
            centimos={3_100_000}
            urgency="pronto"
          />
          <QuoteLine
            label="Alineado y balanceo"
            centimos={1_900_000}
            urgency="puede-esperar"
            decision="rechazado"
          />
        </ul>

        <h3 className="mt-10 mb-4 text-app-title font-bold">
          Tarjeta de la pizarra
        </h3>
        <div className="grid max-w-4xl gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <BoardCard
            plate="BÑT-482"
            vehicle="Toyota Hilux 2016"
            state="reparacion"
            time="7 h"
            mine
          />
          <BoardCard
            plate={board[2].plate}
            vehicle="Hyundai Accent 2012"
            state="aprobacion"
            time="2 días"
            late
          />
          <BoardCard
            plate={board[3].plate}
            vehicle="Nissan Frontier 2019"
            state="listo"
            time="1 h"
          />
        </div>
      </Section>

      <Section id="espacio" title="Espacio, bordes, radios">
        <div className="flex flex-wrap items-end gap-4">
          {[
            "app-xs",
            "app-sm",
            "app-md",
            "app-lg",
            "app-xl",
            "app-2xl",
            "tap",
            "tap-lg",
          ].map((s) => (
            <div key={s} className="grid justify-items-start gap-1">
              <span
                className="block bg-accent outline-2 outline-border-strong"
                style={{
                  width: `var(--spacing-${s})`,
                  height: `var(--spacing-${s})`,
                }}
              />
              <code className="text-app-meta text-ink-muted">{s}</code>
            </div>
          ))}
        </div>
        <div className="mt-8 flex flex-wrap gap-4">
          {["chip", "control", "panel", "bezel"].map((r) => (
            <div
              key={r}
              className="grid size-24 place-items-center border-3 border-border-strong bg-surface-raised text-app-meta"
              style={{ borderRadius: `var(--radius-${r})` }}
            >
              {r}
            </div>
          ))}
        </div>
      </Section>

      <Section id="movimiento" title="Movimiento">
        <p className="mb-6 max-w-2xl text-app-body text-ink-muted">
          Una sola curva (ease-standard), tres duraciones. Con movimiento
          reducido, las muestras quedan quietas en su estado final.
        </p>
        <div className="grid max-w-2xl gap-4">
          {(["fast", "base", "slow"] as const).map((d) => (
            <div key={d} className="grid gap-1">
              <code className="text-app-meta text-ink-muted">
                --duration-{d}
              </code>
              <div className="relative h-10 rounded-control border-2 border-border-strong bg-surface-raised">
                <span
                  className="motion-sample absolute inset-y-1 left-1 w-8 rounded-chip bg-accent outline-2 outline-border-strong"
                  style={{
                    animationDuration: `calc(var(--duration-${d}) * 6)`,
                  }}
                />
              </div>
            </div>
          ))}
          <div className="motion-tape h-6 hazard" aria-hidden="true" />
        </div>
        <style>{`
          @keyframes ds-slide { from { left: 0.25rem } to { left: calc(100% - 2.25rem) } }
          @keyframes ds-tape { to { background-position: 80px 0 } }
          .motion-sample { animation: ds-slide 1s var(--ease-standard) infinite alternate; }
          .motion-tape { animation: ds-tape 2s linear infinite; }
          @media (prefers-reduced-motion: reduce) {
            .motion-sample, .motion-tape { animation: none; }
          }
        `}</style>
      </Section>
      <p className="text-app-meta text-ink-muted">
        {Object.keys(ORDER_STATE_META).length} estados · tokens en
        src/app/globals.css · guía en docs/design-system.md
      </p>
    </main>
  );
}
