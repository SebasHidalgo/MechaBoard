"use client";

import {
  ArrowRight,
  CaretDown,
  Check,
  Checks,
  CircleNotch,
  Clock,
  GearSix,
  House,
  Plus,
  ShieldCheck,
  SignOut,
  User,
  UsersThree,
  WarningOctagon,
  X,
} from "@phosphor-icons/react/dist/ssr";
import { useState, useSyncExternalStore } from "react";
import { menuPanel, menuRow } from "@/app/(app)/PersonMenu";
import { BoardCard } from "@/components/domain/board-card";
import { Money } from "@/components/domain/money";
import { OrderStateChip } from "@/components/domain/order-state-chip";
import { PlateBadge } from "@/components/domain/plate-badge";
import { QuoteLine } from "@/components/domain/quote-line";
import { VehicleDrawing } from "@/components/domain/vehicle-drawing/VehicleDrawing";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { FieldError } from "@/components/ui/field-error";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Notice } from "@/components/ui/notice";
import { PageHeader } from "@/components/ui/page-header";
import { Textarea } from "@/components/ui/textarea";
import { Toaster, toast } from "@/components/ui/toast";
import { Wordmark } from "@/components/ui/wordmark";
import { CONTRAST_PAIRS, contrastRatio } from "@/lib/contrast";
import {
  DRAWINGS,
  type Drawing,
  fromCorners,
  kindsOf,
  type Mark,
} from "@/lib/damage";
import { board } from "@/lib/sample";
import { STALE_VERSION } from "@/lib/stale-action";
import { ORDER_STATES } from "@/lib/tokens";
import { useHydrated } from "@/lib/use-hydrated";
import { cn } from "@/lib/utils";
import { Dates } from "./Dates";
import { Lists } from "./Lists";

const SWATCHES = [
  [
    "Superficies",
    [
      ["surface", "Hueso: el fondo de la app"],
      ["surface-paper", "Papel: barras, menús, hojas"],
      ["surface-raised", "Blanco: tarjetas y campos"],
      ["surface-sunken", "Hundida: presionado, filas"],
      ["surface-inverse", "Tinta: botón ink, avatar"],
    ],
  ],
  [
    "Tinta",
    [
      ["ink", "Texto principal"],
      ["ink-muted", "Texto secundario"],
      ["ink-inverse", "Texto sobre tinta"],
    ],
  ],
  [
    "Bermellón (acento)",
    [
      ["accent", "Acción principal, «Ya está»"],
      ["accent-hover", "Encima (puntero)"],
      ["accent-press", "Presionado"],
    ],
  ],
  [
    "Respuestas",
    [
      ["success", "Éxito"],
      ["success-soft", "Fondo de éxito"],
      ["warning", "Atención"],
      ["warning-soft", "Fondo de atención"],
      ["danger", "Error (carmesí)"],
      ["danger-soft", "Fondo de error"],
    ],
  ],
  [
    "Bordes",
    [
      ["border-strong", "Marco: botones, tarjetas"],
      ["border-field", "Campos (≥ 3:1)"],
      ["border-subtle", "Divisores"],
    ],
  ],
] as const;

const DISPLAY = [
  ["text-display-1", "¿Ya está?", "display-1 · portada del sitio"],
  [
    "text-display-2",
    "Así camina una orden.",
    "display-2 · secciones del sitio",
  ],
  [
    "text-display-3",
    "Pague según su taller.",
    "display-3 · tarjetas del sitio",
  ],
] as const;

const APP_TYPE = [
  ["text-app-hero", "Entre a su taller", "app-hero · 44 px · display"],
  ["text-app-figure", "₡104.412", "app-figure · 32 px · display"],
  ["text-app-title", "Orden OT-0142", "app-title · 26 px · display"],
  ["text-app-heading", "Traspasar el taller", "app-heading · 20 px · display"],
  ["text-app-field", "128 450 km", "app-field · 17 px"],
  ["text-app-body", "Pastillas delanteras al 10 %.", "app-body · 16 px"],
  ["text-app-label", "Kilometraje", "app-label · 15 px"],
  ["text-app-meta", "08:31 · hace 5 min", "app-meta · 13 px, el mínimo"],
] as const;

const VERMILION_YES = [
  "El botón principal de cada pantalla (uno solo).",
  "La insignia «Ya está» y el estado Listo.",
  "La marca de lo actual: la pestaña, el ítem de navegación.",
  "El último dígito de la placa, cuando importa el mes.",
  "En el sitio público, el fondo del cartel y de Costa Rica.",
];

const VERMILION_NO = [
  "Fondos grandes dentro de la app: se usa todo el día.",
  "Errores: el error es carmesí, con ícono y palabra.",
  "Texto sobre hueso o blanco: no llega a 4,5:1.",
  "Dos acciones bermellón en la misma pantalla.",
];

const SHADOWS = ["lifted", "offset", "offset-lg"] as const;

const TEAM = [
  ["Rodrigo Céspedes", "Dueño", "Desde marzo"],
  ["Patricia Quesada", "Administración", "Desde abril"],
  ["Jonathan Araya", "Mecánico", "Desde ayer"],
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
        blocked="Usted es la única dueña del taller y no puede salir: el taller quedaría sin nadie a cargo. Primero traspáselo a otra persona."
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

const DRAWING_NAMES: [Drawing, string][] = [
  ["car", "Automóvil"],
  ["suv", "SUV o todoterreno"],
  ["van", "Panel o microbús"],
  ["pickup", "Pickup"],
  ["truck", "Camión"],
  ["tractor", "Cabezal"],
  ["bus", "Bus"],
  ["motorcycle", "Motocicleta"],
  ["quad", "Cuadraciclo"],
  ["other", "Equipo especial u otro"],
];
// Three marks a drawing: a panel from above, one of a side and a small part.
function sampleMarks(drawing: Drawing): Mark[] {
  const zones = DRAWINGS[drawing];
  return [1, Math.floor(zones.length / 2), zones.length - 1].map((i) => ({
    zone: zones[i],
    kinds: kindsOf(drawing, zones[i]).slice(0, 2),
  }));
}
// A drawing as step 5 has it, without its editor: a part opens at a tap, and closes at the next.
function SampleDrawing({ drawing }: { drawing: Drawing }) {
  const live = useHydrated();
  const [active, setActive] = useState<string | null>(null);
  return (
    <VehicleDrawing
      drawing={drawing}
      marks={sampleMarks(drawing)}
      pick={{
        live,
        held: false,
        active,
        onZone: (zone) => setActive(zone === active ? null : zone),
      }}
    />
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
    <div>
      <table className="w-full numeric text-app-label">
        <thead>
          <tr className="border-b-2 border-border-strong text-left">
            <th className="py-2 pr-3">Muestra</th>
            <th className="py-2 pr-3">Primer plano</th>
            <th className="py-2 pr-3">Fondo</th>
            <th className="py-2 pr-3 text-right">Razón</th>
            <th className="py-2 text-right max-sm:hidden">Mínimo AA</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([fg, bg, min, r]) => (
            <tr key={fg + bg} className="border-b border-border-subtle">
              <td className="py-1.5 pr-3">
                <span
                  className="inline-grid min-h-8 min-w-12 place-items-center rounded-pill border border-border-subtle px-2 font-bold"
                  style={{ background: `var(${bg})`, color: `var(${fg})` }}
                >
                  Aa
                </span>
              </td>
              <td className="py-1.5 pr-3 [overflow-wrap:anywhere]">
                {fg.replace("--color-", "")}
              </td>
              <td className="py-1.5 pr-3 [overflow-wrap:anywhere]">
                {bg.replace("--color-", "")}
              </td>
              <td className="py-1.5 text-right font-bold whitespace-nowrap sm:pr-3">
                {r.toFixed(2)}:1
                <span className="ml-1 sm:hidden">
                  <Verdict ok={r >= min} />
                </span>
              </td>
              <td className="py-1.5 text-right max-sm:hidden">
                {r >= min ? "≥" : "<"} {min} <Verdict ok={r >= min} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// An icon, not ✓ or ✗: the fonts lack those glyphs, and each system's fallback has its own width.
function Verdict({ ok }: { ok: boolean }) {
  const Mark = ok ? Check : X;
  return (
    <>
      <Mark
        aria-hidden
        weight="bold"
        className="inline size-[1em] align-[-0.125em]"
      />
      <span className="sr-only">{ok ? "cumple" : "no cumple"}</span>
    </>
  );
}

function Sub({ children }: { children: React.ReactNode }) {
  return <h3 className="mt-10 mb-4 text-app-title font-bold">{children}</h3>;
}

function Note({ children }: { children: React.ReactNode }) {
  return (
    <p className="mb-6 max-w-2xl text-app-body text-ink-muted">{children}</p>
  );
}

function Row({ name, children }: { name: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <code className="w-28 text-app-meta text-ink-muted">{name}</code>
      {children}
    </div>
  );
}

export function Guide({ today }: { today: string }) {
  const [checked, setChecked] = useState(true);
  return (
    <main className="mx-auto w-full max-w-page px-gut pb-24">
      <header className="py-10">
        <p className="text-app-label font-bold tracking-widest text-ink-muted uppercase">
          Ruta de desarrollo
        </p>
        <h1 className="mt-2 display-tight text-display-2">Sistema de diseño</h1>
        <p className="mt-4 max-w-2xl text-lead text-ink-muted">
          Dirección E, «¿Ya está?». Un cartel bermellón en el sitio; adentro,
          una app tranquila sobre hueso donde el bermellón solo marca lo que
          importa. Todo sale de <code>src/app/globals.css</code>.
        </p>
      </header>

      <Section id="color" title="Color">
        {SWATCHES.map(([group, list]) => (
          <div key={group} className="mb-8">
            <p className="mb-3 text-app-label font-bold">{group}</p>
            <ul className="grid grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] gap-4">
              {list.map(([name, label]) => (
                <li key={name} className="grid gap-2">
                  <span
                    className="h-14 rounded-control border-2 border-border-strong"
                    style={{ background: `var(--color-${name})` }}
                  />
                  <span className="text-app-label font-bold">{label}</span>
                  <code className="text-app-meta text-ink-muted">
                    --color-{name}
                  </code>
                </li>
              ))}
            </ul>
          </div>
        ))}
        <Sub>Dónde va el bermellón</Sub>
        <div className="grid max-w-4xl gap-4 md:grid-cols-2">
          <div className="rounded-panel border-2 border-border-strong bg-surface-raised p-app-lg">
            <p className="mb-3 flex items-center gap-2 font-bold">
              <Checks weight="bold" aria-hidden="true" className="size-5" />
              Sí
            </p>
            <ul className="grid gap-2 text-app-body">
              {VERMILION_YES.map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ul>
          </div>
          <div className="rounded-panel border-2 border-border-strong bg-surface-raised p-app-lg">
            <p className="mb-3 flex items-center gap-2 font-bold text-danger">
              <WarningOctagon
                weight="fill"
                aria-hidden="true"
                className="size-5"
              />
              No
            </p>
            <ul className="grid gap-2 text-app-body">
              {VERMILION_NO.map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ul>
          </div>
        </div>
        <Sub>Contraste (WCAG AA, calculado en vivo)</Sub>
        <Contrast />
      </Section>

      <Section id="tipo" title="Tipografía">
        <Note>
          Big Shoulders para títulos, botones y cifras grandes: alta y
          condensada, de cartel. Atkinson Hyperlegible Next para todo el texto:
          letras que no se confunden con sol ni con prisa. Atkinson Hyperlegible
          Mono para placas y códigos, con un cero cruzado que nunca parece una
          O. Nada baja de 13 px.
        </Note>
        <div className="grid gap-6">
          {DISPLAY.map(([cls, sample, note]) => (
            <div key={cls} className="grid gap-1">
              <span className="text-app-meta text-ink-muted">{note}</span>
              <span className={`font-display font-extrabold ${cls}`}>
                {sample}
              </span>
            </div>
          ))}
        </div>
        <div className="surface-app mt-10 grid gap-3 rounded-panel border-2 border-border-strong bg-surface-raised p-app-lg">
          <p className="text-app-label font-bold">
            Pasos de la app (.surface-app)
          </p>
          {APP_TYPE.map(([cls, sample, note]) => (
            <div
              key={cls}
              className="flex flex-wrap items-baseline justify-between gap-x-4 border-b border-border-subtle pb-2"
            >
              <span
                className={cn(
                  cls,
                  note.includes("display") && "font-display font-extrabold",
                )}
              >
                {sample}
              </span>
              <code className="text-app-meta text-ink-muted">{note}</code>
            </div>
          ))}
          <p className="plate-text text-app-field">
            BÑT-482 · BÑO-060 · 048213
          </p>
        </div>
      </Section>

      <Section id="espacio" title="Espacio, radios y elevación">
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
                className="block rounded-[0.25rem] bg-surface-inverse"
                style={{
                  width: `var(--spacing-${s})`,
                  height: `var(--spacing-${s})`,
                }}
              />
              <code className="text-app-meta text-ink-muted">{s}</code>
            </div>
          ))}
        </div>
        <Note>
          Toda área que se toca mide al menos 44 px (tap); las acciones
          principales en el teléfono, 56 px (tap-lg).
        </Note>
        <div className="flex flex-wrap gap-4">
          {["plate", "control", "panel", "pill"].map((r) => (
            <div
              key={r}
              className="grid h-20 w-28 place-items-center border-2 border-border-strong bg-surface-raised text-app-meta"
              style={{ borderRadius: `var(--radius-${r})` }}
            >
              {r}
            </div>
          ))}
        </div>
        <div className="mt-8 flex flex-wrap gap-6">
          {SHADOWS.map((s) => (
            <div
              key={s}
              className="grid h-20 w-36 place-items-center rounded-panel border-2 border-border-strong bg-surface-raised text-app-meta"
              style={{ boxShadow: `var(--shadow-${s})` }}
            >
              shadow-{s}
            </div>
          ))}
        </div>
      </Section>

      <Section id="movimiento" title="Movimiento">
        <Note>
          Las cosas caen y aterrizan; no se deslizan ni brillan. Una curva
          (ease-standard) para lo que entra y ease-in para lo que sale. Con
          movimiento reducido, todo queda quieto en su estado final.
        </Note>
        <div className="grid max-w-2xl gap-4">
          {(["fast", "base", "slow", "drop", "land"] as const).map((d) => (
            <div key={d} className="grid gap-1">
              <code className="text-app-meta text-ink-muted">
                --duration-{d}
              </code>
              <div className="relative h-10 rounded-control border-2 border-border-strong bg-surface-raised">
                <span
                  className="motion-sample absolute inset-y-1 left-1 w-8 rounded-pill border-[1.5px] border-border-strong bg-accent"
                  style={{
                    animationDuration: `calc(var(--duration-${d}) * 4)`,
                  }}
                />
              </div>
            </div>
          ))}
          <div className="flex gap-3">
            {["¿Ya está?", "Ya está."].map((t, i) => (
              <span
                key={t}
                className="drop-seq rounded-pill border-2 border-border-strong bg-surface-paper px-4 py-2 font-bold"
                style={{ "--i": i } as React.CSSProperties}
              >
                {t}
              </span>
            ))}
          </div>
        </div>
        <style>{`
          @keyframes ds-slide { from { left: 0.25rem } to { left: calc(100% - 2.25rem) } }
          .motion-sample { animation: ds-slide 1s var(--ease-standard) infinite alternate; }
          @media (prefers-reduced-motion: reduce) { .motion-sample { animation: none; } }
        `}</style>
      </Section>

      <Section id="botones" title="Botones">
        <Note>
          Píldoras con letra de cartel. Una sola acción principal (bermellón)
          por pantalla; las demás en tinta, papel o como enlace. Al presionar,
          la sombra se cierra: el botón aterriza, no se mueve.
        </Note>
        <div className="grid gap-6">
          {(["primary", "ink", "outline", "ghost", "destructive"] as const).map(
            (v) => (
              <Row key={v} name={v}>
                <Button variant={v}>Guardar y avisar</Button>
                <Button variant={v} size="sm">
                  <Plus aria-hidden="true" /> Orden
                </Button>
                <Button variant={v} size="lg">
                  Entrar <ArrowRight aria-hidden="true" />
                </Button>
                <Button variant={v} size="icon" aria-label="Agregar">
                  <Plus aria-hidden="true" />
                </Button>
                <Button variant={v} disabled>
                  Deshabilitado
                </Button>
              </Row>
            ),
          )}
          <Row name="estados">
            <Button className="outline-3 outline-offset-3 outline-focus">
              Con foco
            </Button>
            <Button className="bg-accent-hover">Encima</Button>
            <Button className="bg-accent-press shadow-[0_1px_0_var(--color-ink)]">
              Presionado
            </Button>
            <Button disabled aria-busy="true">
              <CircleNotch aria-hidden="true" className="animate-spin" />
              Guardando…
            </Button>
          </Row>
          <Row name="sobre tinta">
            <div className="rounded-panel bg-surface-inverse p-4">
              <Button className="outline-3 outline-offset-3 outline-focus-inverse">
                Foco sobre tinta
              </Button>
            </div>
          </Row>
        </div>
      </Section>

      <Section id="campos" title="Campos">
        <Note>
          Etiqueta siempre visible arriba. El problema de un campo va en el
          campo: borde carmesí, ícono y la palabra «Error», nunca solo color.
        </Note>
        <div className="grid max-w-3xl items-start gap-6 sm:grid-cols-2">
          <div className="grid gap-2">
            <Label htmlFor="d-name">Nombre del cliente</Label>
            <Input id="d-name" placeholder="Carlos Mora" />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="d-km">Kilometraje</Label>
            <Input
              id="d-km"
              defaultValue="128 450"
              inputMode="numeric"
              className="border-ink"
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="d-wa">WhatsApp</Label>
            <Input
              id="d-wa"
              defaultValue="2222-3333"
              aria-invalid="true"
              aria-describedby="d-wa-err"
            />
            <FieldError id="d-wa-err">
              Ese número es fijo: escriba un celular.
            </FieldError>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="d-off">Placa (bloqueada)</Label>
            <Input
              id="d-off"
              defaultValue="BÑT-482"
              disabled
              className="plate-text"
            />
          </div>
          <div className="grid gap-2 sm:col-span-2">
            <Label htmlFor="d-notes">Lo que encontró</Label>
            <Textarea
              id="d-notes"
              defaultValue="Pastillas delanteras al 10 % y discos rayados."
            />
          </div>
          <div className="grid gap-3 sm:col-span-2">
            <div className="flex items-center gap-3">
              <Checkbox
                id="d-c1"
                checked={checked}
                onCheckedChange={(v) => setChecked(v === true)}
              />
              <Label htmlFor="d-c1">Avisarle al cliente por WhatsApp</Label>
            </div>
            <div className="flex items-center gap-3">
              <Checkbox id="d-c2" />
              <Label htmlFor="d-c2">Guardar las fotos en la orden</Label>
            </div>
            <div className="grid gap-1">
              <div className="flex items-center gap-3">
                <Checkbox
                  id="d-c3"
                  aria-invalid="true"
                  aria-describedby="d-c3-err"
                />
                <Label htmlFor="d-c3">Acepto el aviso de privacidad</Label>
              </div>
              <FieldError id="d-c3-err">
                Acepte el aviso para seguir.
              </FieldError>
            </div>
            <div className="flex items-center gap-3">
              <Checkbox id="d-c4" disabled defaultChecked />
              <Label htmlFor="d-c4">Revisión incluida (bloqueada)</Label>
            </div>
          </div>
        </div>
      </Section>

      <Section id="listas" title="Listas">
        <Note>
          Un solo select en toda la app: empieza vacío con su ejemplo, se abre
          con Enter, Espacio o las flechas, y las listas largas se filtran al
          escribir. Sin scripts queda el select del navegador.
        </Note>
        <Lists />
      </Section>

      <Section id="fecha-y-hora" title="Fecha y hora">
        <Note>
          La fecha se escribe (17/12/2026) o se toca en el calendario, que abre
          en el mes de hoy con hoy marcado; los días ya pasados no se pueden
          tocar. La hora se escribe (4:30 p. m.) o se arma con hora, minutos de
          15 en 15 y a. m. o p. m.; si la fecha es hoy, las horas ya pasadas no
          se pueden tocar. En español, sea cual sea el idioma del navegador; sin
          scripts quedan los campos del navegador.
        </Note>
        <Dates today={today} />
      </Section>

      <Section id="insignias" title="Insignias y estados">
        <Note>
          Burbujitas con cola: ícono y palabra juntos, así el estado nunca
          descansa solo en el color.
        </Note>
        <div className="flex flex-wrap items-center gap-3">
          <Badge tone="answer" icon={Checks}>
            Ya está
          </Badge>
          <Badge tone="late" icon={Clock}>
            Atrasado
          </Badge>
          <Badge tone="ok">Aprobado</Badge>
          <Badge tone="wait">Esperando</Badge>
          <Badge tone="error" icon={WarningOctagon}>
            Rechazado
          </Badge>
          <Badge tone="plain" size="sm">
            Dueño
          </Badge>
        </div>
        <div className="mt-6 flex flex-wrap gap-3">
          {ORDER_STATES.map((s) => (
            <OrderStateChip key={s} state={s} />
          ))}
        </div>
      </Section>

      <Section id="tarjetas" title="Tarjetas">
        <div className="grid max-w-4xl gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <BoardCard
            plate="BÑT-482"
            vehicle="Toyota Hilux 2015"
            state="reparacion"
            time="7 h"
            mine
          />
          <BoardCard
            plate={board[2].plate}
            vehicle="Suzuki Vitara 2008"
            state="diagnostico"
            time="2 días"
            late
          />
          <BoardCard
            plate={board[3].plate}
            vehicle="Nissan Frontier 2017"
            state="listo"
            time="1 h"
          />
        </div>
        <div className="mt-6 max-w-md rounded-panel border-2 border-border-strong bg-surface-raised p-app-xl">
          <p className="font-display text-app-title font-extrabold">
            Taller El Pistón
          </p>
          <p className="mt-1 text-app-body text-ink-muted">
            Desamparados, San José · 3 personas
          </p>
          <Button variant="outline" size="sm" className="mt-4">
            Ver el equipo
          </Button>
        </div>
      </Section>

      <Section id="tablas" title="Tablas">
        <div className="max-w-3xl overflow-x-auto rounded-panel border-2 border-border-strong bg-surface-raised">
          <table className="w-full min-w-[30rem] text-app-body">
            <thead>
              <tr className="border-b-2 border-border-strong bg-surface-paper text-left text-app-label">
                <th scope="col" className="px-4 py-3">
                  Persona
                </th>
                <th scope="col" className="px-4 py-3">
                  Rol
                </th>
                <th scope="col" className="px-4 py-3 text-right">
                  Desde
                </th>
              </tr>
            </thead>
            <tbody>
              {TEAM.map(([name, role, since]) => (
                <tr
                  key={name}
                  className="border-b border-border-subtle last:border-b-0"
                >
                  <td className="px-4 py-3 font-bold">{name}</td>
                  <td className="px-4 py-3">
                    <Badge tone="plain" size="sm" tail={false}>
                      {role}
                    </Badge>
                  </td>
                  <td className="px-4 py-3 text-right numeric text-ink-muted">
                    {since}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      <Section id="navegacion" title="Encabezado, navegación y pestañas">
        <div className="max-w-3xl overflow-hidden rounded-panel border-2 border-border-strong bg-surface">
          <div className="flex min-h-16 items-center gap-4 border-b-2 border-border-strong bg-surface-paper px-4">
            <Wordmark className="text-[1.625rem]" />
            <span aria-hidden="true" className="h-8 w-0.5 bg-border-subtle" />
            <span className="flex min-w-0 items-center gap-2">
              <span className="grid min-w-0 leading-tight">
                <span className="truncate text-app-field font-bold">
                  Taller El Pistón
                </span>
                <span className="text-app-meta font-semibold text-ink-muted">
                  Dueño
                </span>
              </span>
              <CaretDown aria-hidden="true" weight="bold" className="size-5" />
            </span>
            <span className="ml-auto flex items-center gap-1">
              {(
                [
                  ["Inicio", House, true],
                  ["Ajustes", GearSix, false],
                ] as const
              ).map(([label, Glyph, current]) => (
                <span
                  key={label}
                  className={cn(
                    "flex min-h-tap items-center gap-2 rounded-pill border-2 pr-4 pl-3 font-bold",
                    current
                      ? "border-border-strong bg-accent"
                      : "border-transparent",
                  )}
                >
                  <Glyph
                    aria-hidden="true"
                    weight={current ? "fill" : "bold"}
                    className="size-5"
                  />
                  {label}
                </span>
              ))}
            </span>
            <span className="grid size-tap place-items-center rounded-pill bg-surface-inverse text-app-label font-bold text-ink-inverse">
              RC
            </span>
          </div>
          <nav
            aria-label="Pestañas de ejemplo"
            className="border-b-2 border-border-subtle bg-surface-paper"
          >
            <ul className="flex">
              {["Equipo", "Invitaciones", "Historial"].map((t, i) => (
                <li key={t} className="flex-1">
                  <a
                    href="#navegacion"
                    aria-current={i === 0 ? "page" : undefined}
                    className={cn(
                      "flex min-h-tap-lg items-center justify-center border-b-4 text-app-label font-bold",
                      i === 0
                        ? "border-accent text-ink"
                        : "border-transparent text-ink-muted",
                    )}
                  >
                    {t}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
          <div className="p-app-xl">
            <PageHeader
              back={{ href: "#navegacion", label: "Ajustes" }}
              title="Equipo"
              lead="Quién entra a Taller El Pistón y con qué rol."
              aside={<Button size="sm">Invitar</Button>}
            />
          </div>
          <ul className="flex border-t-2 border-border-strong bg-surface-paper">
            {[
              ["Inicio", House, true],
              ["Ajustes", GearSix, false],
            ].map(([label, Icon, current]) => {
              const Glyph = Icon as typeof House;
              return (
                <li
                  key={label as string}
                  className="flex flex-1 flex-col items-center gap-0.5 py-2 text-app-meta font-bold"
                >
                  <span
                    className={cn(
                      "grid h-8 w-14 place-items-center rounded-pill border-[1.5px]",
                      current
                        ? "border-border-strong bg-accent"
                        : "border-transparent",
                    )}
                  >
                    <Glyph
                      aria-hidden="true"
                      weight={current ? "fill" : "bold"}
                      className="size-5.5"
                    />
                  </span>
                  {label as string}
                </li>
              );
            })}
          </ul>
        </div>
      </Section>

      <Section id="menu" title="Menú de cuenta">
        <div className={cn(menuPanel, "animate-none")}>
          <div className="border-b border-border-subtle px-3 pt-2 pb-3">
            <p className="font-bold">Rodrigo Céspedes</p>
            <p className="text-app-label text-ink-muted">
              Dueño · Taller El Pistón
            </p>
          </div>
          <ul className="mt-2 grid gap-1">
            {[
              ["Su perfil", User],
              ["Seguridad", ShieldCheck],
              ["Salir", SignOut],
            ].map(([label, Icon]) => {
              const Glyph = Icon as typeof User;
              return (
                <li key={label as string}>
                  <a href="#menu" className={menuRow}>
                    <Glyph
                      aria-hidden="true"
                      weight="bold"
                      className="size-5"
                    />
                    {label as string}
                  </a>
                </li>
              );
            })}
          </ul>
        </div>
      </Section>

      <Section id="vacios" title="Estados vacíos">
        <div className="grid max-w-md justify-items-start gap-3 rounded-panel border-2 border-dashed border-border-field bg-surface-paper p-app-xl">
          <span className="grid size-12 place-items-center rounded-pill border-2 border-border-strong bg-surface-raised">
            <UsersThree aria-hidden="true" weight="bold" className="size-6" />
          </span>
          <p className="font-display text-app-title font-extrabold">
            Todavía no hay nadie más
          </p>
          <p className="text-app-body text-ink-muted">
            Invite a su gente: cada quien entra con su correo.
          </p>
          <Button size="sm">Invitar a alguien</Button>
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
          y el botón carmesí.
        </p>
        <ConfirmDemo />
        <p className="mt-3 max-w-prose text-app-label text-ink-muted">
          Safari no enfoca un botón al tocarlo: quien abre el diálogo se enfoca
          a sí mismo antes de abrirlo, y así el foco tiene adónde volver.
        </p>
      </Section>

      <Section id="dominio" title="Componentes del taller">
        <Sub>Placa</Sub>
        <div className="flex flex-wrap items-end gap-6">
          <PlateBadge plate="BÑT-482" size="lg" />
          <PlateBadge plate="BÑT-482" digit />
          <PlateBadge plate={board[2].plate} size="sm" />
        </div>
        <Sub>Dinero</Sub>
        <div className="flex flex-wrap items-baseline gap-6">
          <Money
            centimos={10_441_200}
            className="font-display text-app-hero font-extrabold"
          />
          <Money centimos={10_441_250} className="text-app-figure font-bold" />
          <Money centimos={-150_000} className="text-app-body" />
          <Money
            centimos={2_240_000}
            struck
            className="text-app-body text-ink-muted"
          />
        </div>
        <Sub>Línea de cotización</Sub>
        <ul className="surface-app max-w-xl rounded-panel border-2 border-border-strong bg-surface-raised px-app-lg py-app-sm">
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
        <Sub>Dibujos para marcar daños</Sub>
        <Note>
          El automóvil, el SUV, el panel y el pickup, desde sus cuatro esquinas:
          dos vistas y «Ver el otro lado» en un teléfono, las cuatro desde 1024
          px. Los demás tipos, desplegados: el techo al centro, el frente
          arriba, atrás abajo y un costado a cada lado. Cada uno lleva tres
          marcas de ejemplo.
        </Note>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-x-8 gap-y-10 sm:grid-cols-2 xl:grid-cols-3">
          {DRAWING_NAMES.map(([drawing, name]) => (
            <figure
              key={drawing}
              className={cn(fromCorners(drawing) && "col-span-full max-w-3xl")}
            >
              <figcaption className="mb-3 text-app-heading font-bold">
                {name}
              </figcaption>
              <div
                data-drawing={drawing}
                className={cn(
                  "max-sm:-mx-4",
                  !fromCorners(drawing) && "sm:max-w-[20.5rem]",
                )}
              >
                <SampleDrawing drawing={drawing} />
              </div>
            </figure>
          ))}
        </div>
      </Section>
      <p className="text-app-meta text-ink-muted">
        Tokens en src/app/globals.css · guía en docs/design-system.md
      </p>
    </main>
  );
}
