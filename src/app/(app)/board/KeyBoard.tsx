import { OrderStateChip } from "@/components/domain/order-state-chip";
import { brand } from "@/lib/brand";
import { board } from "@/lib/sample";
import type { OrderState } from "@/lib/tokens";
import { cn } from "@/lib/utils";
import { ChooserKeys } from "./ChooserKeys";
import { KeySvg, Peg } from "./parts";

// What hangs on the board tells where the person is in sign-in (docs/design-system.md).
export type Scene =
  | { step: "entrar" }
  | { step: "codigo"; digits: string }
  | { step: "nombre"; name: string }
  | { step: "crear"; name: string; where: string; still?: boolean }
  | {
      step: "elegir";
      shops: { shopId: string; shopName: string; roleLabel: string }[];
      // Where the person was going, once the shop is chosen.
      next: string;
    };

// Tailwind needs whole class names: the colour stripe each status leaves on a phone's tag.
const STRIPE: Record<OrderState, string> = {
  recibido: "bg-state-recibido border border-border-strong",
  diagnostico: "bg-state-diagnostico border border-border-strong",
  aprobacion: "bg-state-aprobacion",
  reparacion: "bg-border-strong",
  listo: "bg-state-listo",
  entregado: "bg-state-entregado",
};

const STATE: Record<string, OrderState> = {
  Recibido: "recibido",
  Diagnóstico: "diagnostico",
  "Esperando aprobación": "aprobacion",
  "En reparación": "reparacion",
  Listo: "listo",
};

export function KeyBoard({ scene }: { scene: Scene }) {
  return (
    <Wall
      step={scene.step}
      className="surface-inverse relative flex flex-col overflow-hidden lg:min-h-svh"
    >
      <div className="flex flex-1 flex-col gap-3 px-4 pt-4 pb-4 sm:px-8 lg:gap-10 lg:px-14 lg:pt-12 lg:pb-14">
        {/* Phones keep the name only: the sign would push the form down. */}
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- leaving a person's pages loads a new document (docs/tenancy.md) */}
          <a
            href="/"
            className="inline-flex items-center font-display text-[1.625rem] leading-none font-black tracking-tight text-accent font-stretch-125% lg:text-[3.5rem]"
          >
            {brand.name}
          </a>
          <Sign scene={scene} />
        </div>
        <div className="lg:flex lg:flex-1 lg:flex-col lg:justify-center">
          <Board scene={scene} />
        </div>
        <p
          aria-hidden="true"
          className="hidden max-w-md text-[1.375rem] leading-snug font-semibold text-ink-inverse lg:block"
        >
          {brand.tagline}
        </p>
      </div>
      <div className="h-3 hazard" aria-hidden="true" />
    </Wall>
  );
}

// On the chooser the board holds the only actions, so it is a named region, not the page banner.
function Wall({
  step,
  className,
  children,
}: {
  step: Scene["step"];
  className: string;
  children: React.ReactNode;
}) {
  return step === "elegir" ? (
    <section aria-label="Sus talleres" className={className}>
      {children}
    </section>
  ) : (
    <header className={className}>{children}</header>
  );
}

// The enamel sign over the board: opening time, or the new shop's name being painted.
function Sign({ scene }: { scene: Scene }) {
  if (scene.step === "crear") return null;
  const text =
    scene.step === "elegir"
      ? "Sus talleres"
      : scene.step === "entrar"
        ? "Abierto · 7:00 a. m."
        : "Tablero de llaves";
  return (
    <p
      aria-hidden="true"
      className="rounded-chip border-2 border-ink-inverse-muted px-2.5 py-1 text-app-meta font-bold tracking-[0.14em] text-ink-inverse uppercase max-lg:hidden"
    >
      {text}
    </p>
  );
}

function Board({ scene }: { scene: Scene }) {
  if (scene.step === "crear")
    return (
      <div className="flex flex-col gap-4 lg:flex-1 lg:gap-8">
        <ShopSign name={scene.name} where={scene.where} still={scene.still} />
        {/* Phones keep only the sign: the empty hooks would push the form below the fold. */}
        <div className="max-lg:hidden">
          <Pegboard>
            {[1, 2, 3, 4, 5, 6].map((n) => (
              <Hook key={n} n={n} className={n > 3 ? "max-lg:hidden" : ""}>
                <span className="mt-2 grid h-16 w-full place-items-center rounded-chip border-2 border-dashed border-ink-muted text-app-meta font-bold text-ink-muted lg:h-24">
                  Libre
                </span>
              </Hook>
            ))}
          </Pegboard>
        </div>
      </div>
    );
  if (scene.step === "elegir")
    return (
      // Phones list the shops on the tag instead (elegir-taller/page.tsx).
      <div className="max-lg:hidden">
        <Pegboard label="Sus talleres">
          <ChooserKeys shops={scene.shops} next={scene.next} />
        </Pegboard>
      </div>
    );

  const keys = board.slice(0, 4);
  const focus =
    scene.step === "codigo" ? (
      <CodeTag digits={scene.digits} />
    ) : scene.step === "nombre" ? (
      <NameTag name={scene.name} />
    ) : null;
  return (
    <div aria-hidden="true" className="contents">
      <Pegboard>
        {focus && (
          <Hook n={0} wide>
            {focus}
          </Hook>
        )}
        {keys.map((k, i) => (
          <Hook
            key={k.plate}
            n={i + 1}
            dim={!!focus}
            className={cn(
              focus ? (i > 0 ? "max-lg:hidden" : "") : i > 2 && "max-lg:hidden",
              focus && i > 1 && "lg:hidden",
            )}
          >
            <span
              className="key-swing flex w-full flex-col items-center"
              style={{ "--i": i } as React.CSSProperties}
            >
              <KeySvg />
              {scene.step === "entrar" && i === 2 ? (
                <FlipTag plate={k.plate} vehicle={k.vehicle} />
              ) : (
                <CarTag
                  plate={k.plate}
                  vehicle={k.vehicle}
                  state={STATE[k.status]}
                />
              )}
            </span>
          </Hook>
        ))}
        {[0, 1, 2, 3].map((i) => (
          <Hook
            key={i}
            n={(focus ? 3 : 5) + i}
            className={cn("max-lg:hidden", i > 1 && "lg:max-xl:hidden")}
          >
            <span className="mt-2 grid h-20 w-full place-items-center rounded-chip border-2 border-dashed border-ink-muted text-app-meta font-bold text-ink-muted">
              Libre
            </span>
          </Hook>
        ))}
      </Pegboard>
    </div>
  );
}

function Pegboard({
  children,
  label,
}: {
  children: React.ReactNode;
  label?: string;
}) {
  return (
    <ul
      aria-label={label}
      className="pegboard grid grid-cols-3 gap-x-3 gap-y-4 rounded-panel border-3 border-border-strong px-3 pt-2 pb-3 text-ink lg:grid-cols-3 lg:gap-x-6 lg:gap-y-10 lg:p-8 xl:grid-cols-4"
    >
      {children}
    </ul>
  );
}

function Hook({
  n,
  children,
  dim,
  wide,
  className,
}: {
  n: number;
  children: React.ReactNode;
  dim?: boolean;
  wide?: boolean;
  className?: string;
}) {
  return (
    <li
      className={cn(
        "key-hang flex min-w-0 flex-col items-center transition-opacity duration-(--duration-slow) ease-standard",
        dim && "opacity-45",
        wide && "col-span-2 lg:col-span-2",
        className,
      )}
    >
      {n > 0 ? (
        <Peg n={n} />
      ) : (
        <span className="mt-[1.1rem] h-1.5 w-5 rounded-full bg-ink" />
      )}
      {children}
    </li>
  );
}

// A car key on its ring: ring, bow with its hole, a cut blade.

function TagShell({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "relative -mt-1 flex w-full flex-col items-center gap-1 rounded-chip border-2 border-border-strong bg-surface-raised px-1.5 pt-3 pb-2 shadow-hairline",
        className,
      )}
    >
      <span className="absolute top-1 size-1.5 rounded-full border border-border-strong bg-surface-sunken" />
      {children}
    </span>
  );
}

function Plate({ plate }: { plate: string }) {
  return (
    <span className="rounded-[3px] border-2 border-border-strong bg-surface-raised px-1.5 py-0.5 display-plate numeric text-[1.05rem] leading-none whitespace-nowrap lg:text-[1.35rem]">
      {plate}
    </span>
  );
}

function CarTag({
  plate,
  vehicle,
  state,
}: {
  plate: string;
  vehicle: string;
  state: OrderState;
}) {
  return (
    <TagShell>
      <Plate plate={plate} />
      <span className="hidden text-app-meta leading-tight font-semibold lg:block">
        {vehicle}
      </span>
      <span className="hidden lg:block">
        <OrderStateChip state={state} size="sm" />
      </span>
      <span
        className={cn("h-1.5 w-full rounded-full lg:hidden", STRIPE[state])}
      />
    </TagShell>
  );
}

// The day's first status change: Diagnóstico turns into Listo once the board has settled.
function FlipTag({ plate, vehicle }: { plate: string; vehicle: string }) {
  return (
    <span className="relative w-full [perspective:600px]">
      <span className="tag-flip relative block">
        <span className="tag-face block">
          <CarTag plate={plate} vehicle={vehicle} state="diagnostico" />
        </span>
        <span className="tag-face tag-back block">
          <CarTag plate={plate} vehicle={vehicle} state="listo" />
        </span>
      </span>
    </span>
  );
}

// The code step: a blank tag that gets each digit stamped as it is typed.
function CodeTag({ digits }: { digits: string }) {
  return (
    <span className="key-swing flex w-full flex-col items-center">
      <KeySvg />
      <TagShell className="px-3 pb-3">
        <span className="text-app-meta font-bold tracking-[0.14em] text-ink-muted uppercase">
          Código de entrada
        </span>
        {/* Phones: punched holes, not a second set of boxes right above the real ones. */}
        <span className="flex gap-2 lg:hidden">
          {Array.from({ length: 6 }, (_, i) => (
            <span
              key={`${i}-${digits[i] ? 1 : 0}`}
              className={cn(
                "size-3 rounded-full border-2 border-border-strong",
                digits[i] && "stamp-in bg-ink",
              )}
            />
          ))}
        </span>
        <span className="hidden w-full grid-cols-6 gap-1 lg:grid">
          {Array.from({ length: 6 }, (_, i) => (
            <span
              key={`${i}-${digits[i] ?? ""}`}
              className={cn(
                "grid h-9 place-items-center rounded-[3px] border-2 display-plate numeric text-[1.5rem] leading-none lg:h-12 lg:text-[2rem]",
                digits[i]
                  ? "stamp-in border-border-strong text-ink"
                  : "border-dashed border-ink-muted text-transparent",
              )}
            >
              {digits[i] ?? "0"}
            </span>
          ))}
        </span>
      </TagShell>
    </span>
  );
}

// The name step: the staff key's tag, blank until the person writes on it.
function NameTag({ name }: { name: string }) {
  const clean = name.trim();
  return (
    <span className="key-swing flex w-full flex-col items-center">
      <KeySvg />
      <TagShell className="px-3 pb-3">
        <span className="text-app-meta font-bold tracking-[0.14em] text-ink-muted uppercase">
          Llave de
        </span>
        <span
          className={cn(
            "w-full truncate border-b-2 text-center font-display text-app-figure font-black font-stretch-88%",
            clean
              ? "border-border-strong"
              : "border-dashed border-ink-muted text-ink-muted",
          )}
        >
          {clean || "Su nombre"}
        </span>
      </TagShell>
    </span>
  );
}

// The shop's sign: painted as the name is typed, or still once the shop exists.
function ShopSign({
  name,
  where,
  still,
}: {
  name: string;
  where: string;
  still?: boolean;
}) {
  const clean = name.trim();
  return (
    <div
      aria-hidden="true"
      className="relative rounded-control border-3 border-accent bg-surface-inverse px-4 pt-3 pb-3 lg:px-6 lg:pt-5 lg:pb-5"
    >
      {[
        "top-1.5 left-1.5",
        "top-1.5 right-1.5",
        "bottom-1.5 left-1.5",
        "bottom-1.5 right-1.5",
      ].map((p) => (
        <span
          key={p}
          className={cn(
            "absolute size-1.5 rounded-full bg-ink-inverse-muted",
            p,
          )}
        />
      ))}
      <p
        className={cn(
          !still && "paint-caret",
          "font-display text-[1.75rem] leading-[0.95] font-black break-words font-stretch-92% lg:text-[3rem]",
          clean ? "text-accent" : "text-ink-inverse-muted",
        )}
      >
        {clean || "Su taller"}
      </p>
      <p className="mt-2 text-app-label font-semibold text-ink-inverse">
        {where || "Su cantón"}
      </p>
    </div>
  );
}
