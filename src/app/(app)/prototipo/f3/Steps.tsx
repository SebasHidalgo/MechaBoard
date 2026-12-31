"use client";

import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { FieldError } from "@/components/ui/field-error";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  OptionButton,
  OptionCheckbox,
  OptionTiles,
} from "@/components/ui/option-tiles";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/components/ui/toast";
import { type Order, otNumber, PAUSES, toDo, type Way, when } from "./data";
import { DateTime, readDate } from "./DateTime";
import { Sheet } from "./Sheet";
import {
  type Acting,
  approve,
  back,
  deliver,
  pause,
  ready,
  setDate,
  stepBack,
} from "./store";
import { WhoAndHow } from "./Yes";
import { ORDER_STATE_META } from "@/components/domain/order-state-chip";

export type Step =
  "approve" | "deliver" | "early" | "pause" | "back" | "date" | "ready";
type Props = { o: Order; me: Acting; close: () => void };

const TITLES: Record<Step, string> = {
  approve: "Registrar la aprobación",
  deliver: "Entregar el vehículo",
  early: "Se lo lleva sin terminar",
  pause: "Detener la orden",
  back: "Devolver un paso",
  date: "Cambiar la fecha estimada",
  ready: "Dejar lista la orden",
};

// The questions a step asks before it moves the order (R10); in the product each is a page too, so it works without scripts.
export function StepSheet({
  step,
  onClose,
  o,
  me,
}: {
  step: Step | null;
  onClose: () => void;
  o: Order;
  me: Acting;
}) {
  // The last one stays drawn while the sheet slides away.
  const [last, setLast] = useState<Step>("approve");
  if (step && step !== last) setLast(step);
  const now = step ?? last;
  const Body = {
    approve: Approve,
    deliver: Deliver,
    early: Early,
    pause: PauseIt,
    back: Back,
    date: NewDate,
    ready: Ready,
  }[now];
  return (
    <Sheet
      open={step !== null}
      onOpenChange={(open) => !open && onClose()}
      title={TITLES[now]}
      description={`${otNumber(o.n)}, ${o.vehicle}, placa ${o.plate}`}
      wide={now === "approve"}
    >
      <Body o={o} me={me} close={onClose} />
    </Sheet>
  );
}

function Approve({ o, me, close }: Props) {
  const uid = useId();
  const open = o.jobs.filter((j) => j.approved === undefined);
  const [yes, setYes] = useState(open.map((j) => j.id));
  const [who, setWho] = useState(o.customer);
  const [way, setWay] = useState<Way>("whatsapp");
  const [moved, setMoved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      action="#"
      className="grid gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        const at =
          moved && yes.length ? readDate(new FormData(e.currentTarget)) : null;
        if (typeof at === "string") return setError(at);
        approve(me, o.n, { yes, who, way, promised: at });
        close();
        toast.success(
          yes.length
            ? "Quedó en reparación, con lo que el cliente aprobó."
            : "Quedó lista para retirar, sin reparar.",
        );
      }}
    >
      <fieldset className="grid gap-2">
        <legend className="mb-2 font-bold">¿Qué aprobó?</legend>
        {open.map((j) => (
          <OptionCheckbox
            key={j.id}
            input={
              <input
                type="checkbox"
                className="sr-only"
                checked={yes.includes(j.id)}
                onChange={(e) =>
                  setYes((now) =>
                    e.target.checked
                      ? [...now, j.id]
                      : now.filter((id) => id !== j.id),
                  )
                }
              />
            }
            label={
              <span className="grid gap-0.5">
                <span>{j.work}</span>
                <span className="text-app-label font-normal opacity-80">
                  {j.found}
                </span>
              </span>
            }
          />
        ))}
      </fieldset>
      <WhoAndHow
        id={`${uid}ap`}
        who={who}
        way={way}
        onWho={setWho}
        onWay={setWay}
      />
      {o.promised && yes.length > 0 && (
        <fieldset className="grid gap-3">
          <legend className="mb-1.5 font-bold">
            ¿Sigue para {when(o.promised)}?
          </legend>
          <OptionTiles>
            <OptionButton pressed={!moved} onClick={() => setMoved(false)}>
              Sí, sigue igual
            </OptionButton>
            <OptionButton pressed={moved} onClick={() => setMoved(true)}>
              Cambia la fecha
            </OptionButton>
          </OptionTiles>
          {moved && (
            <DateTime id={`${uid}ap-fecha`} value={o.promised} error={error} />
          )}
        </fieldset>
      )}
      <Button type="submit" size="lg">
        {yes.length === 0
          ? "No aprobó ninguno"
          : yes.length === open.length
            ? "Aprobó todo: a reparación"
            : `Aprobó ${yes.length} de ${open.length}: a reparación`}
      </Button>
    </form>
  );
}

function Deliver({ o, me, close }: Props) {
  const uid = useId();
  const [who, setWho] = useState(o.customer);
  return (
    <form
      action="#"
      className="grid gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        deliver(me, o.n, who);
        close();
        toast.success("Entregado. Salió de la pizarra.");
      }}
    >
      <div className="grid gap-1.5">
        <Label htmlFor={`${uid}en-quien`}>¿Quién se lo lleva?</Label>
        <Input
          id={`${uid}en-quien`}
          value={who}
          onChange={(e) => setWho(e.target.value)}
        />
      </div>
      <p className="text-ink-muted">
        Quedan guardados la fecha, la hora y su nombre. El pago llega con F5.
      </p>
      <Button type="submit" size="lg">
        Entregar
      </Button>
    </form>
  );
}

function Why({
  label,
  button,
  destructive,
  children,
  onWhy,
}: {
  label: string;
  button: string;
  destructive?: boolean;
  children?: React.ReactNode;
  onWhy: (why: string) => void;
}) {
  const uid = useId();
  const [why, setWhy] = useState("");
  const [asked, setAsked] = useState(false);
  const missing = asked && !why.trim();
  return (
    <form
      action="#"
      className="grid gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        setAsked(true);
        if (why.trim()) onWhy(why.trim().replace(/\.*$/, "."));
      }}
    >
      {children}
      <div className="grid gap-1.5">
        <Label htmlFor={`${uid}motivo`}>{label}</Label>
        <Textarea
          id={`${uid}motivo`}
          value={why}
          onChange={(e) => setWhy(e.target.value)}
          aria-invalid={missing || undefined}
          aria-describedby={missing ? `${uid}motivo-error` : undefined}
        />
        {missing && (
          <FieldError id={`${uid}motivo-error`}>Escriba el motivo.</FieldError>
        )}
      </div>
      <Button
        type="submit"
        size="lg"
        variant={destructive ? "destructive" : "primary"}
      >
        {button}
      </Button>
    </form>
  );
}

function Early({ o, me, close }: Props) {
  const uid = useId();
  const [who, setWho] = useState(o.customer);
  return (
    <Why
      label="¿Por qué se lo lleva antes?"
      button="Entregar sin terminar"
      onWhy={(why) => {
        deliver(me, o.n, who, why);
        close();
        toast.success("Entregado sin terminar. Salió de la pizarra.");
      }}
    >
      <div className="grid gap-1.5">
        <Label htmlFor={`${uid}an-quien`}>¿Quién se lo lleva?</Label>
        <Input
          id={`${uid}an-quien`}
          value={who}
          onChange={(e) => setWho(e.target.value)}
        />
      </div>
    </Why>
  );
}

function Back({ o, me, close }: Props) {
  const to = stepBack(o);
  if (!to) return null;
  return (
    <Why
      label={`¿Por qué vuelve a «${ORDER_STATE_META[to].label}»?`}
      button={`Devolver a ${ORDER_STATE_META[to].label}`}
      onWhy={(why) => {
        back(me, o.n, why);
        close();
        toast.success(`Volvió a «${ORDER_STATE_META[to].label}».`);
      }}
    />
  );
}

function PauseIt({ o, me, close }: Props) {
  const uid = useId();
  const [reason, setReason] = useState<keyof typeof PAUSES>("repuesto");
  const [note, setNote] = useState("");
  const [asked, setAsked] = useState(false);
  const missing = asked && reason === "otro" && !note.trim();
  return (
    <form
      action="#"
      className="grid gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        setAsked(true);
        if (reason === "otro" && !note.trim()) return;
        pause(me, o.n, { reason, note: note.trim() });
        close();
        toast.success("Quedó detenida. Sigue en su misma columna.");
      }}
    >
      <fieldset className="grid gap-2">
        <legend className="mb-2 font-bold">¿Qué la detiene?</legend>
        {(Object.keys(PAUSES) as (keyof typeof PAUSES)[]).map((k) => (
          <OptionButton
            key={k}
            pressed={reason === k}
            onClick={() => setReason(k)}
          >
            {PAUSES[k]}
          </OptionButton>
        ))}
      </fieldset>
      <div className="grid gap-1.5">
        <Label htmlFor={`${uid}de-nota`}>
          Detalle{reason !== "otro" && <span>(opcional)</span>}
        </Label>
        <Input
          id={`${uid}de-nota`}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          aria-invalid={missing || undefined}
          aria-describedby={missing ? `${uid}de-error` : undefined}
        />
        {missing && (
          <FieldError id={`${uid}de-error`}>Escriba qué la detiene.</FieldError>
        )}
      </div>
      <p className="text-ink-muted">
        {reason === "repuesto"
          ? "El cliente verá en su enlace: «Esperamos un repuesto». El detalle no lo ve."
          : "Esto no lo ve el cliente."}
      </p>
      <Button type="submit" size="lg">
        Detener la orden
      </Button>
    </form>
  );
}

function NewDate({ o, me, close }: Props) {
  const uid = useId();
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      action="#"
      className="grid gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        const at = readDate(new FormData(e.currentTarget));
        if (typeof at === "string") return setError(at);
        setDate(me, o.n, at);
        close();
        toast.success("Fecha cambiada. El cliente ya la ve en su enlace.");
      }}
    >
      <DateTime id={`${uid}fe`} value={o.promised} error={error} />
      <Button type="submit" size="lg">
        Guardar la fecha
      </Button>
    </form>
  );
}

function Ready({ o, me, close }: Props) {
  const left = toDo(o);
  return (
    <div className="grid gap-5">
      <p>
        {left.length === 1
          ? "Falta marcar un trabajo. Al seguir, queda como hecho por usted:"
          : `Faltan ${left.length} trabajos por marcar. Al seguir, quedan como hechos por usted:`}
      </p>
      <ul className="grid list-disc gap-1 pl-5 font-bold">
        {left.map((j) => (
          <li key={j.id}>{j.work}</li>
        ))}
      </ul>
      <Button
        size="lg"
        onClick={() => {
          ready(me, o.n);
          close();
          toast.success("Quedó lista.");
        }}
      >
        Todo está hecho: dejarla lista
      </Button>
      <Button variant="outline" size="lg" onClick={close}>
        Todavía no
      </Button>
    </div>
  );
}
