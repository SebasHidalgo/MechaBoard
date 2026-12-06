import {
  ChatCircleDots,
  Checks,
  EnvelopeSimple,
  PhoneX,
} from "@phosphor-icons/react/dist/ssr";
import { brand } from "@/lib/brand";
import { cn } from "@/lib/utils";

// What the ink panel tells at each step of signing in; decorative, hidden from readers.
export type Scene =
  | { step: "entrar" }
  | { step: "codigo" }
  | { step: "nombre"; name: string }
  | { step: "crear"; name: string; where: string; still?: boolean }
  | { step: "elegir" }
  | { step: "aviso" };

const BUBBLE =
  "bubble-tail w-fit max-w-full rounded-[1.75rem] border-2 px-6 py-3.5 font-display text-[2rem] leading-[1.05] font-bold [--tail-border:2px] [--tail-inset:1.5rem] [--tail-size:1rem] drop-seq";
const ASKS = `${BUBBLE} border-border-strong bg-surface-paper text-ink shadow-[5px_6px_0_var(--color-border-inverse)]`;
const ANSWER = `${BUBBLE} bubble-tail-end self-end border-border-strong bg-accent text-accent-ink shadow-[5px_6px_0_var(--color-border-inverse)]`;

const order = (i: number) => ({ "--i": i }) as React.CSSProperties;

export function AuthScene({ scene }: { scene: Scene }) {
  switch (scene.step) {
    case "codigo":
      return (
        <div className="flex max-w-lg flex-col gap-8">
          <div
            className="w-fit drop-seq rounded-panel border-2 border-border-strong bg-surface-paper px-6 py-5 text-ink shadow-[5px_6px_0_var(--color-border-inverse)]"
            style={order(0)}
          >
            <p className="flex items-center gap-2 text-app-label font-bold text-ink-muted">
              <EnvelopeSimple weight="bold" className="size-5" />
              Correo de {brand.name}
            </p>
            <p className="mt-2 font-display text-[1.75rem] leading-none font-bold">
              Su código para entrar
            </p>
            <div className="mt-4 flex gap-2">
              {Array.from({ length: 6 }, (_, i) => (
                <span
                  key={i}
                  className="grid h-12 w-9 place-items-center rounded-plate border-2 border-border-strong bg-surface-raised"
                >
                  <span className="size-2 rounded-full bg-ink" />
                </span>
              ))}
            </div>
          </div>
          <p className={ANSWER} style={order(1)}>
            Ya casi está.
          </p>
        </div>
      );
    case "nombre":
      return (
        <div className="flex max-w-lg flex-col gap-7">
          <p className={ASKS} style={order(0)}>
            ¿Con quién hablo?
          </p>
          <p className={cn(ANSWER, "break-words")} style={order(1)}>
            {scene.name.trim() ? `Con ${scene.name.trim()}.` : "Con…"}
          </p>
        </div>
      );
    case "crear":
      return (
        <div className="flex max-w-lg flex-col gap-7">
          <div
            className="drop-seq rounded-panel border-2 border-border-strong bg-surface-paper px-6 pt-5 pb-6 text-ink shadow-[5px_6px_0_var(--color-border-inverse)]"
            style={order(0)}
          >
            <p className="text-app-label font-bold text-ink-muted">
              Pizarra de hoy
            </p>
            <p className="mt-1 font-display text-[2.25rem] leading-none font-extrabold break-words">
              {scene.name.trim() || "Su taller"}
            </p>
            {scene.where && (
              <p className="mt-1 text-app-body text-ink-muted">{scene.where}</p>
            )}
            <div className="mt-4 grid grid-cols-5 gap-2">
              {Array.from({ length: 5 }, (_, i) => (
                <span
                  key={i}
                  className="h-14 rounded-[0.625rem] border-[1.5px] border-dashed border-border-field"
                />
              ))}
            </div>
          </div>
          <p className={ANSWER} style={order(1)}>
            {scene.still ? "Lo esperan." : "Ya está."}
          </p>
        </div>
      );
    default:
      return (
        <div className="flex max-w-lg flex-col gap-6">
          <p className={ASKS} style={order(0)}>
            ¿Ya está mi carro?
          </p>
          <p
            className="flex w-fit drop-seq items-center gap-2.5 rounded-pill border-2 border-ink-inverse px-5 py-2.5 font-display text-[1.5rem] leading-none font-bold text-ink-inverse"
            style={order(1)}
          >
            <PhoneX weight="fill" className="size-6" />
            Llamada perdida (3)
          </p>
          <p className={ASKS} style={order(2)}>
            <ChatCircleDots
              weight="bold"
              className="mr-2 inline size-7 align-[-0.12em]"
            />
            ¿Me lo tienen para hoy?
          </p>
          {scene.step !== "aviso" && (
            <p
              className={cn(ANSWER, "flex items-center gap-3")}
              style={order(3)}
            >
              Ya está.
              <Checks weight="bold" className="size-8" />
            </p>
          )}
        </div>
      );
  }
}
