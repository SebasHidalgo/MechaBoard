"use client";

import { DeviceTablet } from "@phosphor-icons/react/dist/ssr";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Notice } from "@/components/ui/notice";
import { PageHeader } from "@/components/ui/page-header";
import { Region, RegionTitle } from "@/components/ui/region";
import { toast } from "@/components/ui/toast";
import { BASE, people } from "../data";
import { Sheet } from "../Sheet";
import { Shell } from "../Shell";
import { useActing } from "../store";

type PinState = "tiene" | "bloqueado" | "primero" | "sin";
const PIN: Record<
  PinState,
  { tone: "ok" | "error" | "wait" | "plain"; label: string; line: string }
> = {
  tiene: { tone: "ok", label: "Tiene PIN", line: "Lo escogió el 8 de enero." },
  bloqueado: {
    tone: "error",
    label: "Bloqueado",
    line: "Falló 5 veces. Se abre solo a las 10:32 a. m.",
  },
  primero: {
    tone: "wait",
    label: "PIN de una vez",
    line: "Sirve una vez, por 24 horas. Al entrar escoge el suyo.",
  },
  sin: { tone: "plain", label: "Sin PIN", line: "Todavía no puede entrar." },
};

// Ajustes, «Modo taller» (R17, R18, R19): the devices turned on, and each person's PIN, never its digits.
export function Devices() {
  const router = useRouter();
  const { role } = useActing(false);
  const [on, setOn] = useState(true);
  const [asking, setAsking] = useState(false);
  const [fresh, setFresh] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [extra, setExtra] = useState<string[]>([]);
  const [pins, setPins] = useState<Record<string, PinState>>({
    tono: "tiene",
    memo: "bloqueado",
    kike: "tiene",
    yadira: "sin",
  });
  const list = [
    ...people
      .filter((p) => p.role === "mecanico" || p.role === "dueno")
      .map((p) => ({
        id: p.id,
        name: p.name,
        line: p.pinOnly ? "Mecánico, sin correo" : p.roleLabel,
      })),
    ...extra.map((name) => ({ id: name, name, line: "Mecánico, sin correo" })),
  ].sort((a, b) => a.line.localeCompare(b.line) * -1);
  const give = (id: string) => {
    setPins((now) => ({ ...now, [id]: "primero" }));
    setFresh(id);
  };
  if (role !== "dueno" && role !== "administracion")
    return (
      <Shell ids={[18, 19, 17]}>
        <div className="grid gap-6">
          <PageHeader title="Modo taller" />
          <Notice tone="warning" title="Esto es de Dueño y Administración">
            Cámbiese de rol arriba, en «Ver como», para verlo.
          </Notice>
        </div>
      </Shell>
    );
  return (
    <Shell ids={[18, 19, 17]}>
      <div className="grid gap-8">
        <PageHeader
          title="Modo taller"
          lead="Una tableta o un teléfono que se queda en el taller. Muestra la pizarra, y cada mecánico entra con su PIN."
        />
        <Region className="grid gap-4">
          <RegionTitle className="font-display text-app-title font-extrabold">
            Aparatos encendidos
          </RegionTitle>
          {on ? (
            <div className="flex flex-wrap items-center gap-x-5 gap-y-3 rounded-panel border-2 border-border-strong bg-surface-raised p-4 sm:p-5">
              <DeviceTablet
                aria-hidden="true"
                weight="bold"
                className="size-8 shrink-0"
              />
              <div className="min-w-0 flex-1 basis-56">
                <p className="text-app-field font-bold">Tableta del taller</p>
                <p className="text-ink-muted">
                  La encendió Yadira el 8 de enero. Se usó hace 2 minutos.
                </p>
              </div>
              <Button
                variant="outline"
                onClick={() => {
                  setOn(false);
                  toast.success("Apagada. Ya no muestra nada.");
                }}
              >
                Apagar
              </Button>
            </div>
          ) : (
            <p className="rounded-panel border-2 border-dashed border-border-field bg-surface-paper px-5 py-6 text-ink-muted">
              Ningún aparato encendido.
            </p>
          )}
          <Button
            size="lg"
            className="justify-self-stretch sm:justify-self-start"
            onClick={() => setAsking(true)}
          >
            Encender en este aparato
          </Button>
        </Region>
        <Region className="grid gap-4">
          <RegionTitle className="font-display text-app-title font-extrabold">
            El PIN de cada quien
          </RegionTitle>
          <ul className="divide-y-2 divide-border-subtle rounded-panel border-2 border-border-strong bg-surface-raised">
            {list.map((p) => {
              const s = PIN[pins[p.id] ?? "sin"];
              return (
                <li
                  key={p.id}
                  className="flex flex-wrap items-center gap-x-5 gap-y-3 px-4 py-4 sm:px-5"
                >
                  <div className="min-w-0 flex-1 basis-60">
                    <p className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                      <span className="text-app-field font-bold">{p.name}</span>
                      <Badge tone={s.tone} size="sm" tail={false}>
                        {s.label}
                      </Badge>
                    </p>
                    <p className="text-app-label text-ink-muted">
                      {p.line}. {s.line}
                    </p>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    aria-label={`Dar un PIN nuevo a ${p.name}`}
                    onClick={() => give(p.id)}
                  >
                    PIN nuevo
                  </Button>
                </li>
              );
            })}
          </ul>
          <Button
            variant="outline"
            size="lg"
            className="justify-self-stretch sm:justify-self-start"
            onClick={() => setAdding(true)}
          >
            Agregar un mecánico sin correo
          </Button>
        </Region>
      </div>
      <Sheet
        open={asking}
        onOpenChange={setAsking}
        title="Encender en este aparato"
        description="Su cuenta se cierra aquí y queda solo la pizarra. Para volver a la app normal, entre de nuevo con su correo."
      >
        <form
          action="#"
          className="grid gap-5"
          onSubmit={(e) => {
            e.preventDefault();
            router.push(`${BASE}/taller`);
          }}
        >
          <div className="grid gap-1.5">
            <Label htmlFor="ap-nombre">¿Cómo le dicen en el taller?</Label>
            <Input id="ap-nombre" defaultValue="Tableta del taller" />
          </div>
          <Button type="submit" size="lg">
            Encender y cerrar mi cuenta
          </Button>
        </form>
      </Sheet>
      <Sheet
        open={adding}
        onOpenChange={setAdding}
        title="Agregar un mecánico sin correo"
        description="Entra solo desde el aparato del taller, con su PIN."
      >
        <form
          action="#"
          className="grid gap-5"
          onSubmit={(e) => {
            e.preventDefault();
            const name = String(
              new FormData(e.currentTarget).get("nombre") ?? "",
            ).trim();
            if (!name) return;
            setExtra((now) => [...now, name]);
            setAdding(false);
            give(name);
          }}
        >
          <div className="grid gap-1.5">
            <Label htmlFor="me-nombre">Nombre</Label>
            <Input id="me-nombre" name="nombre" required />
          </div>
          <Button type="submit" size="lg">
            Agregar y darle un PIN
          </Button>
        </form>
      </Sheet>
      <Sheet
        open={fresh !== null}
        onOpenChange={(open) => !open && setFresh(null)}
        title="PIN de una sola vez"
        description="Dígaselo en persona. Al entrar escoge el suyo, y este deja de servir."
      >
        <p className="text-center font-display numeric text-app-hero font-extrabold tracking-[0.3em]">
          7305
        </p>
        <p className="text-ink-muted">
          No se vuelve a mostrar. Si se pierde, dele otro.
        </p>
        <Button size="lg" onClick={() => setFresh(null)}>
          Ya se lo di
        </Button>
      </Sheet>
    </Shell>
  );
}
