import Link from "next/link";
import { brand } from "@/lib/brand";
import { cn } from "@/lib/utils";

// Sign-in and first-run screens: the shop's key board. The form hangs on a key tag (a llave's
// llavero) under an ink band; on wide screens the board itself fills the left half.
export function AuthFrame({
  eyebrow,
  title,
  lead,
  children,
}: {
  eyebrow: string;
  title: string;
  lead?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="grid min-h-svh grid-rows-[auto_1fr] lg:grid-cols-[minmax(0,1fr)_minmax(0,36rem)] lg:grid-rows-1">
      <Board />
      <main className="relative flex flex-col px-4 pb-10 sm:px-8 lg:justify-center lg:py-16">
        <article className="relative mx-auto mt-5 w-full max-w-md rounded-panel border-3 border-border-strong bg-surface-raised px-5 pt-9 pb-6 sm:px-7 lg:mt-0">
          {/* The tag's punched hole and its string up to the band. */}
          <span
            aria-hidden="true"
            className="absolute top-3 left-1/2 size-4 -translate-x-1/2 rounded-full border-3 border-border-strong bg-surface"
          />
          <span
            aria-hidden="true"
            className="absolute bottom-[calc(100%-1.25rem)] left-1/2 h-14 w-0.5 -translate-x-1/2 bg-border-strong lg:hidden"
          />
          <p className="text-app-label font-bold tracking-[0.14em] text-ink-muted uppercase">
            {eyebrow}
          </p>
          <h1 className="mt-2 font-display text-[1.875rem] leading-[0.95] font-black tracking-tight text-balance font-stretch-88%">
            {title}
          </h1>
          {lead && <div className="mt-3 text-ink-muted">{lead}</div>}
          <div className="mt-6">{children}</div>
        </article>
      </main>
    </div>
  );
}

// The ink band on phones; the key board with its tags on wide screens. Decorative.
function Board() {
  return (
    <header className="surface-inverse relative flex flex-col overflow-hidden lg:min-h-svh">
      <div className="flex items-end justify-between px-4 pt-6 pb-10 sm:px-8 lg:flex-1 lg:flex-col lg:items-start lg:justify-between lg:px-14 lg:pt-14 lg:pb-14">
        <Link
          href="/"
          className="font-display text-[2.75rem] leading-none font-black tracking-tight text-accent font-stretch-125% lg:text-[clamp(5rem,9vw,9rem)]"
        >
          {brand.name}
        </Link>
        <p className="hidden max-w-md text-[1.375rem] leading-snug font-semibold text-ink-inverse lg:block">
          {brand.tagline}
        </p>
        <Hooks />
      </div>
      <div className="h-3 hazard" aria-hidden="true" />
    </header>
  );
}

const TAGS = [
  { plate: "BMR 418", note: "Frenos", tilt: "-rotate-3" },
  { plate: "CL 20931", note: "Diagnóstico", tilt: "rotate-2" },
  { plate: "TSJ 077", note: "Listo", tilt: "-rotate-1", done: true },
];

function Hooks() {
  return (
    <ul
      aria-hidden="true"
      className="hidden w-full grid-cols-3 gap-6 lg:grid xl:max-w-2xl"
    >
      {TAGS.map((t) => (
        <li key={t.plate} className="flex flex-col items-center">
          <span className="size-3 rounded-full bg-ink-inverse-muted" />
          <span className="h-10 w-0.5 bg-ink-inverse-muted" />
          <span
            className={cn(
              "relative flex w-full origin-top flex-col items-center gap-2 rounded-panel border-3 border-border-strong px-3 pt-7 pb-4 text-ink",
              t.done ? "bg-success text-success-ink" : "bg-surface",
              t.tilt,
            )}
          >
            <span className="absolute top-2 size-3 rounded-full border-2 border-border-strong bg-surface-inverse" />
            <span className="rounded-chip border-2 border-border-strong bg-surface-raised px-2 py-1 display-plate numeric text-[1.5rem] leading-none text-ink">
              {t.plate}
            </span>
            <span className="text-app-label font-bold">{t.note}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}
