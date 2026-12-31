"use client";

import {
  ArrowUUpLeft,
  DeviceTablet,
  HandPalm,
  Key,
  NotePencil,
  Plus,
  WhatsappLogo,
} from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";
import { useState } from "react";
import { OrderStateChip } from "@/components/domain/order-state-chip";
import { PlateBadge } from "@/components/domain/plate-badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { PageHeader } from "@/components/ui/page-header";
import { Region, RegionTitle } from "@/components/ui/region";
import { toast } from "@/components/ui/toast";
import { Marks } from "./Card";
import {
  BASE,
  DEVICE,
  firstName,
  type Order,
  otNumber,
  PAUSES,
  person,
  since,
  span,
  toDo,
  upper,
  when,
} from "./data";
import { Jobs } from "./Jobs";
import { Path } from "./Path";
import { type Step, StepSheet } from "./Steps";
import {
  type Acting,
  done,
  isOffice,
  mayWork,
  notice,
  ready,
  resume,
  start,
  stepBack,
  take,
  useDemo,
} from "./store";

const title = "font-display text-app-title font-extrabold";

// An order's page: what comes next first, then its facts, its diagnosis and its road (R4, R5, R7, R13, R15).
export function OrderView({
  n,
  me,
  back,
}: {
  n: number;
  me: Acting;
  back: { href: string; label: string };
}) {
  const o = useDemo().orders.find((x) => x.n === n)!;
  const [step, setStep] = useState<Step | null>(null);
  const base = me.device ? `${BASE}/taller` : BASE;
  const here = `${base}/ordenes/${n}`;
  const office = isOffice(me.role);
  const works = mayWork(me, o);
  const gone = o.state === "entregado";
  const facts: {
    term: string;
    value: React.ReactNode;
    act?: React.ReactNode;
  }[] = [
    {
      term: "Fecha estimada",
      value: o.promised ? upper(when(o.promised)) : "Sale del diagnóstico",
      act: office && o.promised && !gone && o.state !== "listo" && (
        <Change onClick={() => setStep("date")} what="la fecha estimada" />
      ),
    },
    {
      term: "A cargo",
      value: person(o.mechanic)?.name ?? "Sin asignar",
      act: office && !gone && (
        <Link
          href={`${here}/asignar`}
          aria-label={`${o.mechanic ? "Cambiar" : "Asignar"} el mecánico`}
          className={change}
        >
          {o.mechanic ? "Cambiar" : "Asignar"}
        </Link>
      ),
    },
    { term: "Cliente", value: o.customer },
    { term: "Recepción", value: `R-${String(o.n).padStart(4, "0")}` },
  ];
  return (
    <div className="grid gap-6 md:gap-8">
      <PageHeader
        back={back}
        title={otNumber(o.n)}
        lead={o.vehicle}
        aside={
          <>
            <PlateBadge plate={o.plate} />
            <div className="grid justify-items-start gap-2">
              <OrderStateChip state={o.state} />
              <Marks o={o} size="sm" />
            </div>
          </>
        }
      />
      <Next o={o} me={me} works={works} here={here} ask={setStep} />
      <dl className="grid grid-cols-2 gap-0.5 overflow-hidden rounded-panel border-2 border-border-strong bg-border-subtle lg:grid-cols-4">
        {facts.map((f) => (
          <div
            key={f.term}
            className="grid content-start gap-0.5 bg-surface-raised px-4 py-3"
          >
            <dt className="text-app-label text-ink-muted">{f.term}</dt>
            <dd className="font-bold">{f.value}</dd>
            {f.act && <dd>{f.act}</dd>}
          </div>
        ))}
      </dl>
      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-10">
        <div className="grid min-w-0 gap-8">
          <Region className="grid gap-3">
            <RegionTitle className={title}>
              Lo que reportó el cliente
            </RegionTitle>
            <p className="bubble-tail rounded-panel border-2 border-border-strong bg-surface-paper px-4 py-3.5 text-app-field">
              {o.reported}
            </p>
          </Region>
          <Region className="grid gap-3">
            <RegionTitle className={title}>Diagnóstico</RegionTitle>
            {o.jobs.length ? (
              <Jobs
                o={o}
                onDone={
                  works && o.state === "reparacion"
                    ? (job) => {
                        done(me, n, job);
                        toast.success("Trabajo marcado como hecho.");
                      }
                    : null
                }
              />
            ) : (
              <p className="rounded-panel border-2 border-dashed border-border-field bg-surface-paper px-5 py-6 text-ink-muted">
                Todavía no se ha revisado.
              </p>
            )}
            {o.note && (
              <p className="flex items-start gap-2.5">
                <NotePencil
                  aria-hidden="true"
                  weight="bold"
                  className="mt-0.5 size-5 shrink-0"
                />
                <span>
                  <span className="font-bold">Nota interna.</span> {o.note}
                </span>
              </p>
            )}
            {o.approval && (
              <p className="text-ink-muted">
                {o.unrepaired ? "No aprobó" : "Aprobó"} {o.approval.who},{" "}
                {when(o.approval.at)}
              </p>
            )}
          </Region>
        </div>
        <div className="grid gap-8 lg:row-span-2">
          <Region className="grid gap-4">
            <RegionTitle className={title}>Recorrido</RegionTitle>
            <Path o={o} />
          </Region>
          {works && !gone && (
            <Region className="grid gap-3">
              <RegionTitle className={title}>Más</RegionTitle>
              <div className="grid gap-2">
                {!o.pause && o.state !== "listo" && (
                  <Button variant="outline" onClick={() => setStep("pause")}>
                    <HandPalm aria-hidden="true" weight="bold" />
                    Detener la orden
                  </Button>
                )}
                {office && stepBack(o) && (
                  <Button variant="outline" onClick={() => setStep("back")}>
                    <ArrowUUpLeft aria-hidden="true" weight="bold" />
                    Devolver un paso
                  </Button>
                )}
                {office && o.state !== "listo" && (
                  <Button variant="outline" onClick={() => setStep("early")}>
                    <Key aria-hidden="true" weight="bold" />
                    Se lo lleva sin terminar
                  </Button>
                )}
              </div>
            </Region>
          )}
        </div>
        <Region className="grid gap-3">
          <RegionTitle className={title}>Historial</RegionTitle>
          <ol className="divide-y-2 divide-border-subtle border-y-2 border-border-subtle">
            {o.history.map((h, i) => (
              <li
                key={o.history.length - i}
                className="grid gap-x-5 gap-y-0.5 py-3 sm:grid-cols-[10.5rem_minmax(0,1fr)]"
              >
                <span className="numeric text-app-label text-ink-muted">
                  {upper(when(h.at))}
                </span>
                <span>
                  <span className="font-bold">{firstName(h.by)}.</span> {h.text}
                  {h.device && (
                    <span className="mt-0.5 flex items-center gap-1.5 text-app-label text-ink-muted">
                      <DeviceTablet
                        aria-hidden="true"
                        weight="bold"
                        className="size-4"
                      />
                      Desde {DEVICE}
                    </span>
                  )}
                </span>
              </li>
            ))}
          </ol>
        </Region>
      </div>
      <StepSheet step={step} onClose={() => setStep(null)} o={o} me={me} />
    </div>
  );
}

const change =
  "-ml-1 inline-flex min-h-tap cursor-pointer items-center rounded-pill px-1 text-app-label font-bold underline underline-offset-4 hover:no-underline focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus";
function Change({ onClick, what }: { onClick: () => void; what: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`Cambiar ${what}`}
      className={change}
    >
      Cambiar
    </button>
  );
}

// «Qué sigue»: who has the ball, for how long, and the one step this person may take.
function Next({
  o,
  me,
  works,
  here,
  ask,
}: {
  o: Order;
  me: Acting;
  works: boolean;
  here: string;
  ask: (s: Step) => void;
}) {
  const office = isOffice(me.role);
  const free = !o.mechanic;
  const left = toDo(o).length;
  const go = (href: string, label: string, variant?: "outline") => (
    <Link href={href} className={buttonVariants({ size: "lg", variant })}>
      {label}
    </Link>
  );
  const act = (
    label: React.ReactNode,
    onClick: () => void,
    variant?: "outline",
  ) => (
    <Button size="lg" variant={variant} onClick={onClick}>
      {label}
    </Button>
  );
  const write = act(
    <>
      <WhatsappLogo aria-hidden="true" weight="bold" />
      Escribir al cliente
    </>,
    () => toast.info("Aquí se abre WhatsApp con el mensaje ya escrito."),
    "outline",
  );
  let says: string;
  let buttons: React.ReactNode = null;
  if (o.state === "entregado") {
    says = "Entregado: ya no está en la pizarra";
  } else if (!works && free) {
    says = "Nadie la tiene todavía";
    buttons = act("Tomar esta orden", () => {
      take(me, o.n);
      toast.success("Es suya.");
    });
  } else if (!works) {
    says = `La tiene ${firstName(o.mechanic)}: usted puede leerla`;
  } else if (o.state === "recibido") {
    says = free ? "Falta que alguien la tome" : "Falta revisarlo";
    const begin = act(
      "Empezar diagnóstico",
      () => {
        start(me, o.n);
        toast.success("En diagnóstico.");
      },
      office && free ? "outline" : undefined,
    );
    buttons = (
      <>
        {office && free && go(`${here}/asignar`, "Asignar un mecánico")}
        {begin}
        {office && go(`${here}/diagnostico`, "Ya se sabe qué hacer", "outline")}
      </>
    );
  } else if (o.state === "diagnostico") {
    says = "Falta terminar el diagnóstico";
    buttons = go(
      `${here}/diagnostico`,
      o.jobs.length ? "Seguir el diagnóstico" : "Escribir el diagnóstico",
    );
  } else if (o.state === "aprobacion") {
    says = "Falta que el cliente apruebe";
    buttons = office && (
      <>
        {act("Registrar la aprobación", () => ask("approve"))}
        {write}
      </>
    );
  } else if (o.state === "reparacion") {
    says = left
      ? `${left === 1 ? "Falta" : "Faltan"} ${left} ${left === 1 ? "trabajo" : "trabajos"} por hacer`
      : "Todo está hecho";
    buttons = (
      <>
        {act(
          "Dejar lista",
          () => {
            if (left) return ask("ready");
            ready(me, o.n);
            toast.success("Quedó lista.");
          },
          left ? "outline" : undefined,
        )}
        {go(`${here}/diagnostico`, "Encontré algo más", "outline")}
      </>
    );
  } else {
    says = o.unrepaired
      ? "Lista para retirar, sin reparar"
      : "Lista: falta que vengan por ella";
    buttons = office && (
      <>
        {act("Entregar", () => ask("deliver"))}
        {act(
          <>
            <WhatsappLogo aria-hidden="true" weight="bold" />
            Avisar por WhatsApp
          </>,
          () => {
            notice(me, o.n);
            toast.info("Aquí se abre WhatsApp con el aviso ya escrito.");
          },
          "outline",
        )}
      </>
    );
  }
  return (
    <Region className="grid gap-4 rounded-panel border-2 border-border-strong bg-surface-raised p-4 sm:p-6">
      <div className="grid gap-1">
        <RegionTitle className="font-display text-app-title font-extrabold">
          {says}
        </RegionTitle>
        {o.state !== "entregado" && (
          <p className="text-ink-muted">
            Desde {when(since(o))} ({span(since(o))})
            {o.state === "aprobacion" && !office
              ? ". La oficina le pregunta al cliente."
              : ""}
          </p>
        )}
      </div>
      {o.pause && (
        <Notice
          tone="warning"
          title={`Detenida: ${PAUSES[o.pause.reason].toLowerCase()}`}
        >
          <p>
            {o.pause.note ? `${o.pause.note} ` : ""}Desde {when(o.pause.since)}
          </p>
          {works && (
            <Button
              variant="outline"
              size="sm"
              className="mt-3"
              onClick={() => {
                resume(me, o.n);
                toast.success("La orden volvió a andar.");
              }}
            >
              Ya se puede seguir
            </Button>
          )}
        </Notice>
      )}
      {o.unaccepted && (
        <Notice
          tone="warning"
          title="El cliente todavía no acepta la recepción"
        >
          Le llegó su enlace. Se puede ir revisando.
        </Notice>
      )}
      {buttons && (
        <div className="grid gap-3 sm:flex sm:flex-wrap">{buttons}</div>
      )}
      {works && o.state === "reparacion" && left > 0 && (
        <p className="flex items-center gap-2 text-app-label text-ink-muted">
          <Plus aria-hidden="true" weight="bold" className="size-4 shrink-0" />
          Lo que se agregue ahora vuelve a preguntársele al cliente.
        </p>
      )}
    </Region>
  );
}
