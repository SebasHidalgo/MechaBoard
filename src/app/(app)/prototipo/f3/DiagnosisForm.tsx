"use client";

import { Camera, Plus, Trash } from "@phosphor-icons/react/dist/ssr";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { FieldError } from "@/components/ui/field-error";
import { Label } from "@/components/ui/label";
import { OptionButton, OptionTiles } from "@/components/ui/option-tiles";
import { PageHeader } from "@/components/ui/page-header";
import { Region, RegionTitle } from "@/components/ui/region";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/components/ui/toast";
import { type Job, otNumber, URGENCY, type Urgency, type Way } from "./data";
import { DateTime, readDate } from "./DateTime";
import {
  type Acting,
  finishDiagnosis,
  isOffice,
  saveJobs,
  useDemo,
} from "./store";
import { WhoAndHow } from "./Yes";

type Draft = Omit<Job, "parts"> & { parts: string };
const blank = (id: string): Draft => ({
  id,
  found: "",
  work: "",
  parts: "",
  urgency: "urgente",
  photos: 0,
});
const toJob = (d: Draft): Job => ({
  ...d,
  found: d.found.trim(),
  work: d.work.trim(),
  parts: d.parts
    .split("\n")
    .map((p) => p.trim())
    .filter(Boolean),
});

// Writing the diagnosis, job by job, with the estimated date at its end (R13, R14, R15); during a repair, only what was found since (R5).
export function DiagnosisForm({
  n,
  me,
  back,
}: {
  n: number;
  me: Acting;
  back: string;
}) {
  const router = useRouter();
  const uid = useId();
  const o = useDemo().orders.find((x) => x.n === n)!;
  const more = o.state === "reparacion";
  const office = isOffice(me.role);
  const [jobs, setJobs] = useState<Draft[]>(() =>
    more || !o.jobs.length
      ? [blank(`n${o.jobs.length}`)]
      : o.jobs.map((j) => ({ ...j, parts: j.parts.join("\n") })),
  );
  const [count, setCount] = useState(o.jobs.length + 1);
  const [note, setNote] = useState(o.note);
  // «Ya se sabe qué hacer» arrives here from an order nobody has looked at yet.
  const [already, setAlready] = useState(office && o.state === "recibido");
  const [who, setWho] = useState(o.customer);
  const [way, setWay] = useState<Way>("persona");
  const [tried, setTried] = useState(false);
  const [dateError, setDateError] = useState<string | null>(null);
  const edit = (id: string, next: Partial<Draft>) =>
    setJobs((now) => now.map((j) => (j.id === id ? { ...j, ...next } : j)));
  const all = () => [...(more ? o.jobs : []), ...jobs.map(toJob)];
  return (
    <form
      action="#"
      className="grid gap-8"
      onSubmit={(e) => {
        e.preventDefault();
        setTried(true);
        const at = readDate(new FormData(e.currentTarget));
        setDateError(typeof at === "string" ? at : null);
        const missing = jobs.find((j) => !j.found.trim() || !j.work.trim());
        if (missing)
          return document
            .getElementById(
              `${uid}${missing.id}-${missing.found.trim() ? "hacer" : "encontro"}`,
            )
            ?.focus();
        if (typeof at === "string") return;
        finishDiagnosis(me, n, {
          jobs: all(),
          note: note.trim(),
          promised: at,
          yes: office && already ? { who, way } : null,
        });
        toast.success(
          office && already
            ? "Listo: ya está en reparación."
            : "Diagnóstico terminado. Ahora falta que el cliente apruebe.",
        );
        router.push(back);
      }}
    >
      <PageHeader
        back={{ href: back, label: otNumber(n) }}
        title={more ? "Encontré algo más" : "Diagnóstico"}
        lead={`${o.vehicle}, placa ${o.plate}. Reportó: ${o.reported}`}
      />
      <div className="grid gap-5">
        {jobs.map((j, i) => {
          const noFound = tried && !j.found.trim();
          const noWork = tried && !j.work.trim();
          return (
            <Region
              key={j.id}
              className="grid gap-4 rounded-panel border-2 border-border-strong bg-surface-raised p-4 sm:p-6"
            >
              <div className="flex min-h-tap items-center justify-between gap-3">
                <RegionTitle className="font-display text-app-title font-extrabold">
                  {jobs.length > 1 || i > 0 ? `Trabajo ${i + 1}` : "Trabajo"}
                </RegionTitle>
                {jobs.length > 1 && (
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={`Quitar el trabajo ${i + 1}`}
                    onClick={() =>
                      setJobs((now) => now.filter((x) => x.id !== j.id))
                    }
                  >
                    <Trash aria-hidden="true" weight="bold" />
                    Quitar
                  </Button>
                )}
              </div>
              <div className="grid gap-4 md:grid-cols-2">
                <div className="grid content-start gap-1.5">
                  <Label htmlFor={`${uid}${j.id}-encontro`}>
                    ¿Qué encontró?
                  </Label>
                  <Textarea
                    id={`${uid}${j.id}-encontro`}
                    value={j.found}
                    onChange={(e) => edit(j.id, { found: e.target.value })}
                    aria-invalid={noFound || undefined}
                    aria-describedby={
                      noFound ? `${uid}${j.id}-encontro-error` : undefined
                    }
                  />
                  {noFound && (
                    <FieldError id={`${uid}${j.id}-encontro-error`}>
                      Escriba qué encontró.
                    </FieldError>
                  )}
                </div>
                <div className="grid content-start gap-1.5">
                  <Label htmlFor={`${uid}${j.id}-hacer`}>
                    ¿Qué hay que hacer?
                  </Label>
                  <Textarea
                    id={`${uid}${j.id}-hacer`}
                    value={j.work}
                    onChange={(e) => edit(j.id, { work: e.target.value })}
                    aria-invalid={noWork || undefined}
                    aria-describedby={
                      noWork ? `${uid}${j.id}-hacer-error` : undefined
                    }
                  />
                  {noWork && (
                    <FieldError id={`${uid}${j.id}-hacer-error`}>
                      Escriba qué hay que hacer.
                    </FieldError>
                  )}
                </div>
              </div>
              <fieldset className="grid gap-1.5">
                <legend className="mb-1.5 text-app-label font-bold">
                  ¿Qué tan urgente es?
                </legend>
                <OptionTiles>
                  {(Object.keys(URGENCY) as Urgency[]).map((u) => (
                    <OptionButton
                      key={u}
                      pressed={j.urgency === u}
                      onClick={() => edit(j.id, { urgency: u })}
                    >
                      {URGENCY[u]}
                    </OptionButton>
                  ))}
                </OptionTiles>
              </fieldset>
              <div className="grid gap-4 md:grid-cols-2">
                <div className="grid content-start gap-1.5">
                  <Label htmlFor={`${uid}${j.id}-repuestos`}>
                    Repuestos
                    <span className="font-normal text-ink-muted">
                      uno por línea, opcional
                    </span>
                  </Label>
                  <Textarea
                    id={`${uid}${j.id}-repuestos`}
                    value={j.parts}
                    onChange={(e) => edit(j.id, { parts: e.target.value })}
                    placeholder="Ej.: 1 filtro de aceite"
                  />
                </div>
                <div className="grid content-start gap-1.5">
                  <p className="text-app-label font-bold">
                    Fotos{" "}
                    <span className="font-normal text-ink-muted">
                      hasta 4, opcional
                    </span>
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {Array.from({ length: j.photos }, (_, k) => (
                      <span
                        key={k}
                        className="grid size-20 place-items-center rounded-control border-2 border-border-strong bg-surface-sunken text-app-meta font-bold"
                      >
                        Foto {k + 1}
                      </span>
                    ))}
                    {j.photos < 4 && (
                      <button
                        type="button"
                        onClick={() => edit(j.id, { photos: j.photos + 1 })}
                        className="grid size-20 cursor-pointer place-items-center content-center gap-1 rounded-control border-2 border-dashed border-border-field bg-surface-paper text-app-meta font-bold hover:border-border-strong active:bg-surface-sunken"
                      >
                        <Camera
                          aria-hidden="true"
                          weight="bold"
                          className="size-6"
                        />
                        Tomar
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </Region>
          );
        })}
        <Button
          variant="outline"
          size="lg"
          className="justify-self-start"
          onClick={() => {
            setJobs((now) => [...now, blank(`n${count}`)]);
            setCount(count + 1);
          }}
        >
          <Plus aria-hidden="true" weight="bold" />
          Agregar otro trabajo
        </Button>
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor={`${uid}nota`}>
          Nota interna
          <span className="font-normal text-ink-muted">
            solo la ve el taller
          </span>
        </Label>
        <Textarea
          id={`${uid}nota`}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </div>
      <Region className="grid gap-4 rounded-panel border-2 border-border-strong bg-surface-paper p-4 sm:p-6">
        <div className="grid gap-1">
          <RegionTitle className="font-display text-app-title font-extrabold">
            ¿Para cuándo puede estar listo?
          </RegionTitle>
          <p className="text-ink-muted">
            El cliente la ve en su enlace al terminar.
          </p>
        </div>
        <div className="max-w-xl">
          <DateTime id={`${uid}di`} value={o.promised} error={dateError} />
        </div>
      </Region>
      {office && (
        <fieldset className="grid max-w-2xl gap-4">
          <legend className="mb-3 font-display text-app-title font-extrabold">
            ¿El cliente ya aprobó?
          </legend>
          <OptionTiles>
            <OptionButton pressed={!already} onClick={() => setAlready(false)}>
              No, hay que preguntarle
            </OptionButton>
            <OptionButton pressed={already} onClick={() => setAlready(true)}>
              Sí, ya aprobó
            </OptionButton>
          </OptionTiles>
          {already && (
            <WhoAndHow
              id={`${uid}di`}
              who={who}
              way={way}
              onWho={setWho}
              onWay={setWay}
            />
          )}
        </fieldset>
      )}
      <div className="grid gap-3 border-t-2 border-border-strong pt-5 sm:flex sm:flex-row-reverse sm:justify-end">
        <Button type="submit" size="lg">
          {more ? "Agregar y preguntar" : "Terminar diagnóstico"}
        </Button>
        {!more && (
          <Button
            variant="outline"
            size="lg"
            onClick={() => {
              saveJobs(
                me,
                n,
                all().filter((j) => j.found || j.work),
                note.trim(),
              );
              toast.success("Guardado. Puede seguir después.");
              router.push(back);
            }}
          >
            Guardar y seguir después
          </Button>
        )}
      </div>
    </form>
  );
}
