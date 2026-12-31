import {
  ArrowRight,
  CaretRight,
  ListNumbers,
} from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";
import { ORDER_STATE_META } from "@/components/domain/order-state-chip";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { PageHeader } from "@/components/ui/page-header";
import { Wordmark } from "@/components/ui/wordmark";
import { ORDER_STATES, type OrderState } from "@/lib/tokens";
import { BASE, SHOP } from "./data";
import { DecisionBody } from "./Decision";
import { decision, decisions, GROUPS } from "./decisions";
import { prompts, risks, stored } from "./plan";

// Each state's keeper and its way out (R3, R4).
const FLOW: Record<OrderState, { who: string; out: string }> = {
  recibido: {
    who: "Le toca al taller",
    out: "Alguien la toma y empieza a revisar.",
  },
  diagnostico: {
    who: "Le toca al mecánico",
    out: "Escribe los trabajos y la fecha estimada.",
  },
  aprobacion: {
    who: "Le toca al cliente",
    out: "La oficina anota qué aprobó, quién y por dónde.",
  },
  reparacion: {
    who: "Le toca al mecánico",
    out: "Marca cada trabajo como hecho.",
  },
  listo: {
    who: "Le toca al cliente",
    out: "Viene por él y la oficina lo entrega.",
  },
  entregado: {
    who: "Ya no espera a nadie",
    out: "Sale de la pizarra y queda en el historial.",
  },
};

const SCREENS = [
  {
    href: `${BASE}/pizarra`,
    name: "La pizarra",
    line: "Nueve vehículos de una mañana. Cambie de rol arriba para ver lo que ve cada uno.",
  },
  {
    href: `${BASE}/ordenes/142`,
    name: "Una orden en reparación",
    line: "Una Hilux con cuatro trabajos: uno hecho, dos por hacer y uno que el cliente no aprobó.",
  },
  {
    href: `${BASE}/ordenes/144/diagnostico`,
    name: "Escribir un diagnóstico",
    line: "Por trabajos, y al final la fecha estimada.",
  },
  {
    href: `${BASE}/ordenes/141`,
    name: "Registrar una aprobación",
    line: "Una CR-V que espera al cliente, con tres trabajos por aprobar.",
  },
  {
    href: `${BASE}/ordenes/146/asignar`,
    name: "Asignar un mecánico",
    line: "Cada persona con lo que ya tiene a cargo.",
  },
  {
    href: `${BASE}/taller`,
    name: "El modo taller",
    line: "La tableta: escoger el nombre, el PIN (4826) y lo que ve el mecánico.",
  },
  {
    href: `${BASE}/aparatos`,
    name: "Encender la tableta y dar los PIN",
    line: "En Ajustes, para Dueño y Administración.",
  },
  {
    href: `${BASE}/enlace`,
    name: "Lo que ve el cliente",
    line: "El avance en su enlace, estado por estado.",
  },
];

const CAN: { what: string; who: string }[] = [
  {
    what: "Ver la pizarra completa",
    who: "Todos. En la tableta, también sin PIN",
  },
  { what: "Leer cualquier orden", who: "Todos. En la tableta, con PIN" },
  { what: "Asignar y reasignar", who: "Dueño, Administración, Recepción" },
  {
    what: "Tomar una orden sin mecánico",
    who: "Mecánico, también en la tableta",
  },
  {
    what: "Diagnóstico, trabajos hechos, detener, dejar lista",
    who: "El mecánico a cargo, también en la tableta. Dueño, Administración, Recepción",
  },
  {
    what: "Poner la fecha al terminar el diagnóstico",
    who: "Quien lo termina",
  },
  { what: "Cambiar la fecha después", who: "Dueño, Administración, Recepción" },
  { what: "Registrar la aprobación", who: "Dueño, Administración, Recepción" },
  {
    what: "Entregar y devolver un paso",
    who: "Dueño, Administración, Recepción",
  },
  { what: "Reabrir una entrega, anular", who: "Dueño, Administración" },
  { what: "Aparatos y PIN", who: "Dueño, Administración" },
  {
    what: "Teléfono y correo del cliente",
    who: "Dueño, Administración, Recepción",
  },
];

const NOT_YET = [
  "Precios y cotizaciones (F4), pagos y caja (F5).",
  "Mensajes que salen solos (F8), inventario y compras (F9).",
  "Ayudantes por trabajo, comisiones, cronómetro y trabajar sin señal (F10).",
  "Avisos al teléfono del mecánico: la pizarra cambia sola, pero nada suena.",
  "Imprimir la orden en papel. Ningún documento lo pide; si sus talleres la usan, dígalo.",
];

const h2 = "font-display text-app-hero font-extrabold text-balance";
const h3 = "font-display text-app-title font-extrabold text-balance";
const box = "rounded-panel border-2 border-border-strong bg-surface-raised";
const jump =
  "flex min-h-tap items-center gap-2 rounded-control px-2 py-1 leading-tight hover:bg-surface-sunken focus-visible:outline-3 focus-visible:outline-offset-0 focus-visible:outline-focus";

function Index() {
  return (
    <div className="grid gap-5">
      <ul>
        {[
          ["#resumen", "En resumen"],
          ["#pantallas", "Las pantallas"],
          ["#importan", "Las que más importan"],
        ].map(([href, label]) => (
          <li key={href}>
            <a href={href} className={`${jump} font-bold`}>
              {label}
            </a>
          </li>
        ))}
      </ul>
      {GROUPS.map((g) => (
        <div key={g.id} className="grid gap-1">
          <p className="px-2 font-bold">{g.title}</p>
          <ul>
            {g.ids.map((id) => (
              <li key={id}>
                <a href={`#r${id}`} className={jump}>
                  <span className="w-8 shrink-0 numeric font-bold">R{id}</span>
                  <span>{decision(id).short}</span>
                </a>
              </li>
            ))}
          </ul>
        </div>
      ))}
      <ul>
        {[
          ["#roles", "Qué puede cada rol"],
          ["#datos", "Qué se guarda"],
          ["#despues", "Lo que F3 no trae"],
          ["#abogado", "Para el abogado"],
          ["#plan", "El plan de prompts"],
          ["#riesgos", "Los riesgos"],
        ].map(([href, label]) => (
          <li key={href}>
            <a href={href} className={`${jump} font-bold`}>
              {label}
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}

// The proposal (docs.local/prompts/F3-plan.md): drawn whole on the server, so it reads without scripts.
export default function Page() {
  return (
    <div className="min-h-svh">
      <header className="top-bar sticky top-0 z-sticky border-b-2 border-border-strong bg-surface-paper">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <Wordmark className="text-[1.625rem]" />
          <Link
            href={`${BASE}/pizarra`}
            className={buttonVariants({ variant: "ink", size: "sm" })}
          >
            Abrir el prototipo
          </Link>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 pt-6 pb-20 sm:px-6 md:pt-10 lg:px-8">
        <PageHeader
          title="F3: órdenes, pizarra y modo taller"
          lead={`La propuesta, con ${decisions.length} decisiones para usted, y un prototipo que se puede tocar con datos inventados de ${SHOP}. Nada de esto está construido, y nada de lo que toque se guarda.`}
        />
        <details className="mt-6 rounded-panel border-2 border-border-strong bg-surface-paper lg:hidden">
          <summary className="flex min-h-tap-lg cursor-pointer items-center gap-2 px-4 font-bold">
            <ListNumbers aria-hidden="true" weight="bold" className="size-5" />
            Ir a una parte
          </summary>
          <nav aria-label="Partes de la propuesta" className="px-2 pb-4">
            <Index />
          </nav>
        </details>
        <div className="mt-8 grid items-start gap-12 lg:grid-cols-[15rem_minmax(0,1fr)]">
          <nav
            aria-label="Partes de la propuesta"
            className="sticky top-22 hidden max-h-[calc(100svh-7rem)] overflow-y-auto pr-2 text-app-label lg:block"
          >
            <Index />
          </nav>
          <div className="grid min-w-0 gap-16">
            <section id="resumen" className="grid gap-6">
              <h2 className={h2}>En resumen</h2>
              <div className="grid max-w-[66ch] gap-3 text-app-field">
                <p>
                  Hoy la app recibe el vehículo y ahí termina. F3 cuenta lo que
                  pasa después: quién lo revisa, qué le encontró, para cuándo
                  está, si el cliente ya aprobó y cuándo se lo llevó.
                </p>
                <p>
                  Cada recepción se vuelve una orden con su mismo número. La
                  orden avanza en la pizarra, y el mecánico la mueve desde una
                  tableta del taller con su PIN, sin cuenta ni teléfono propio.
                </p>
              </div>
              <ol className="grid gap-0.5 overflow-hidden rounded-panel border-2 border-border-strong bg-border-subtle sm:grid-cols-2 xl:grid-cols-3">
                {ORDER_STATES.map((s) => {
                  const { label, icon: Icon } = ORDER_STATE_META[s];
                  return (
                    <li
                      key={s}
                      className="grid content-start gap-2 bg-surface-raised p-4 sm:p-5"
                    >
                      <span className="flex items-center gap-2 font-display text-app-heading font-extrabold">
                        <Icon
                          aria-hidden="true"
                          weight="bold"
                          className="size-5 shrink-0"
                        />
                        {label}
                      </span>
                      <span>
                        <span className="font-bold">{FLOW[s].who}.</span>{" "}
                        <span className="text-ink-muted">{FLOW[s].out}</span>
                      </span>
                    </li>
                  );
                })}
              </ol>
            </section>

            <section id="pantallas" className="grid gap-5">
              <h2 className={h2}>Las pantallas</h2>
              <p className="max-w-[66ch]">
                En cada una, la franja de arriba trae las decisiones que se ven
                ahí: al tocar una, se lee sin salir de la pantalla.
              </p>
              <ul
                className={`${box} divide-y-2 divide-border-subtle overflow-hidden`}
              >
                {SCREENS.map((s) => (
                  <li key={s.href}>
                    <Link
                      href={s.href}
                      className="flex min-h-tap-lg items-center gap-4 px-4 py-3.5 transition-colors duration-(--duration-fast) ease-standard hover:bg-surface-paper focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-focus active:bg-surface-sunken sm:px-5"
                    >
                      <span className="grid min-w-0 flex-1 gap-0.5">
                        <span className="text-app-field font-bold">
                          {s.name}
                        </span>
                        <span className="text-ink-muted">{s.line}</span>
                      </span>
                      <CaretRight
                        aria-hidden="true"
                        weight="bold"
                        className="size-5 shrink-0"
                      />
                    </Link>
                  </li>
                ))}
              </ul>
            </section>

            <section id="importan" className="grid gap-5">
              <h2 className={h2}>Las que más importan</h2>
              <p className="max-w-[66ch]">
                Si tiene poco tiempo, lea estas primero. Las demás siguen lo que
                ya decidió en F2, o cuesta menos cambiarlas después.
              </p>
              <ul className="divide-y-2 divide-border-subtle border-y-2 border-border-strong">
                {decisions
                  .filter((d) => d.key)
                  .map((d) => (
                    <li key={d.id}>
                      <a
                        href={`#r${d.id}`}
                        className="grid grid-cols-[3.25rem_minmax(0,1fr)_auto] items-center gap-3 py-3.5 focus-visible:outline-3 focus-visible:outline-offset-0 focus-visible:outline-focus"
                      >
                        <span className="font-display numeric text-app-figure font-extrabold">
                          R{d.id}
                        </span>
                        <span className="grid gap-0.5">
                          <span className="text-app-field font-bold">
                            {d.title}
                          </span>
                          <span className="text-ink-muted">{d.key}</span>
                        </span>
                        <ArrowRight
                          aria-hidden="true"
                          weight="bold"
                          className="size-5"
                        />
                      </a>
                    </li>
                  ))}
              </ul>
            </section>

            {GROUPS.map((g) => (
              <section key={g.id} id={g.id} className="grid gap-10">
                <h2 className={h2}>{g.title}</h2>
                {g.ids.map((id) => {
                  const d = decision(id);
                  return (
                    <article
                      key={id}
                      id={`r${id}`}
                      className="grid gap-5 border-t-2 border-border-strong pt-5"
                    >
                      <h3 className="grid gap-x-4 gap-y-1 sm:grid-cols-[3.5rem_minmax(0,1fr)]">
                        <span className="font-display numeric text-app-figure font-extrabold">
                          R{id}
                        </span>
                        <span className="self-center font-display text-app-title font-extrabold text-balance">
                          {d.title}
                        </span>
                      </h3>
                      <div className="sm:pl-18">
                        <DecisionBody d={d} folded />
                      </div>
                    </article>
                  );
                })}
              </section>
            ))}

            <section id="roles" className="grid gap-5">
              <h2 className={h2}>Qué puede cada rol</h2>
              <p className="max-w-[66ch]">
                Cada línea la cumplen la pantalla, el servidor y la base de
                datos, como en F2.
              </p>
              <dl className={`${box} divide-y-2 divide-border-subtle`}>
                {CAN.map((c) => (
                  <div
                    key={c.what}
                    className="grid gap-x-6 gap-y-0.5 px-4 py-3 sm:grid-cols-2 sm:px-5"
                  >
                    <dt className="font-bold">{c.what}</dt>
                    <dd className="text-ink-muted">{c.who}</dd>
                  </div>
                ))}
              </dl>
            </section>

            <section id="datos" className="grid gap-5">
              <h2 className={h2}>Qué se guarda</h2>
              <p className="max-w-[66ch]">
                Tablas nuevas, todas con las reglas por taller y por rol de
                siempre. Los nombres pueden cambiar al construir.
              </p>
              <dl className={`${box} divide-y-2 divide-border-subtle`}>
                {stored.map((t) => (
                  <div
                    key={t.name}
                    className="grid gap-x-6 gap-y-0.5 px-4 py-3 sm:grid-cols-[14rem_minmax(0,1fr)] sm:px-5"
                  >
                    <dt className="font-bold">{t.name}</dt>
                    <dd className="text-ink-muted">{t.text}</dd>
                  </div>
                ))}
              </dl>
            </section>

            <section id="despues" className="grid gap-5">
              <h2 className={h2}>Lo que F3 no trae</h2>
              <ul className="grid max-w-[66ch] list-disc gap-2 pl-5">
                {NOT_YET.map((t) => (
                  <li key={t}>{t}</li>
                ))}
              </ul>
            </section>

            <section id="abogado" className="grid gap-5">
              <h2 className={h2}>Para el abogado</h2>
              <ul className="grid max-w-[66ch] gap-3">
                {decisions
                  .filter((d) => d.lawyer)
                  .map((d) => (
                    <li key={d.id} className="flex items-start gap-3">
                      <a
                        href={`#r${d.id}`}
                        className="inline-flex min-h-tap w-tap shrink-0 items-center numeric font-bold underline underline-offset-4"
                      >
                        R{d.id}
                      </a>
                      <span className="pt-2.5">{d.lawyer}</span>
                    </li>
                  ))}
              </ul>
              <Notice title="Lo que no pude confirmar">
                No logré leer completos la Ley 7472 y su reglamento, así que
                esta propuesta no cita ningún artículo sobre reparaciones. Esas
                preguntas van junto con las que F2 ya le dejó al abogado.
              </Notice>
            </section>

            <section id="plan" className="grid gap-6">
              <h2 className={h2}>El plan de prompts</h2>
              <p className="max-w-[66ch]">
                {prompts.length} prompts, en este orden, cada uno pensado para
                caber en 6 o 7 horas. Desde F3-B la pizarra ya se puede usar a
                mano. {prompts.filter((p) => p.follow).length} necesitan un
                segundo PR, porque prohíben algo que la app en producción
                todavía hace: primero se publica la app que ya no lo hace, y
                después la regla (docs/deploy.md §5.1).
              </p>
              <ol className="grid gap-5">
                {prompts.map((p) => (
                  <li key={p.id} className={`${box} grid gap-3 p-4 sm:p-5`}>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                      <h3 className={h3}>
                        <span className="numeric">{p.id}</span>. {p.title}
                      </h3>
                      {p.follow && (
                        <Badge tone="wait" size="sm" tail={false}>
                          Con segundo PR
                        </Badge>
                      )}
                    </div>
                    <p className="max-w-[70ch]">{p.builds}</p>
                    <p className="max-w-[70ch] text-ink-muted">
                      <span className="font-bold text-ink">
                        Lo que lo demuestra.
                      </span>{" "}
                      {p.proof}
                    </p>
                    {p.follow && (
                      <p className="max-w-[70ch] text-ink-muted">
                        <span className="font-bold text-ink">
                          El segundo PR.
                        </span>{" "}
                        {p.follow}
                      </p>
                    )}
                  </li>
                ))}
              </ol>
              <p className="max-w-[66ch] text-ink-muted">
                Si le urge más la tableta, F3-G puede ir justo después de F3-B:
                la pizarra colgada en la pared, todavía sin trabajar desde ella.
              </p>
            </section>

            <section id="riesgos" className="grid gap-5">
              <h2 className={h2}>Los riesgos</h2>
              <dl className="divide-y-2 divide-border-subtle border-y-2 border-border-strong">
                {risks.map((r) => (
                  <div key={r.title} className="grid gap-1 py-4">
                    <dt className="text-app-field font-bold">{r.title}</dt>
                    <dd className="max-w-[70ch] text-ink-muted">{r.text}</dd>
                  </div>
                ))}
              </dl>
            </section>
          </div>
        </div>
      </main>
    </div>
  );
}
