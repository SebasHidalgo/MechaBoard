import type { Icon } from "@phosphor-icons/react";
import Link from "next/link";
import { cn } from "@/lib/utils";
import { TARGET_ROW } from "@/components/ui/trail-text";
import { Region, RegionList, RegionTitle } from "@/components/ui/region";

// What Administración's pages share: a list's head, a table that stacks on phones, an empty list, and the dates.

const zone = { timeZone: "America/Costa_Rica" } as const;
const dayFmt = new Intl.DateTimeFormat("es-CR", {
  ...zone,
  day: "numeric",
  month: "short",
});
const dateFmt = new Intl.DateTimeFormat("es-CR", {
  ...zone,
  day: "numeric",
  month: "short",
  year: "numeric",
});
const longDayFmt = new Intl.DateTimeFormat("es-CR", {
  ...zone,
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
});
const hourFmt = new Intl.DateTimeFormat("es-CR", {
  ...zone,
  timeStyle: "short",
});
export const day = (d: Date) => dayFmt.format(d);
export const date = (d: Date) => dateFmt.format(d);
export const longDay = (d: Date) => longDayFmt.format(d);
export const hour = (d: Date) => hourFmt.format(d);

// A list's heading with how many it holds, as Equipo's.
export function ListHead({ title, count }: { title: string; count: number }) {
  return (
    <div className="flex items-center gap-3">
      <RegionTitle className="font-display text-app-title font-extrabold">
        {title}
      </RegionTitle>
      <span
        aria-hidden="true"
        className="grid h-7 min-w-7 place-items-center rounded-pill border-2 border-border-strong bg-surface-paper px-2 numeric text-app-label font-bold"
      >
        {count}
      </span>
    </div>
  );
}

// A white panel: from 1024 px a paper head row over hairline rows, the columns `grid` sets; on phones each row a card of its own lines.
export function Table({
  label,
  heads,
  grid,
  children,
}: {
  label?: string;
  heads: string[];
  grid: string;
  children: React.ReactNode;
}) {
  return (
    <div className="overflow-hidden rounded-panel border-2 border-border-strong bg-surface-raised">
      <div
        aria-hidden="true"
        className={cn(
          "hidden border-b-2 border-border-strong bg-surface-paper px-5 py-2.5 text-app-meta font-bold tracking-[0.12em] text-ink-muted uppercase lg:grid lg:gap-6",
          grid,
        )}
      >
        {heads.map((h, i) => (
          <span key={i} className={i === heads.length - 1 ? "text-right" : ""}>
            {h}
          </span>
        ))}
      </div>
      <RegionList
        aria-label={label}
        className="divide-y-2 divide-border-subtle"
      >
        {children}
      </RegionList>
    </div>
  );
}

// One table row: stacked on phones, the panel's columns from 1024 px.
export const rowClass = (grid: string) =>
  cn("grid gap-3 px-4 py-4 sm:px-5 lg:items-center lg:gap-6", TARGET_ROW, grid);

// The actions' cell: even buttons across a phone, at the row's end from 640 px.
export const actionsClass =
  "grid auto-cols-fr grid-flow-col gap-2 sm:flex sm:justify-end";

// An empty list: one icon, one line.
export function Empty({
  icon: Glyph,
  children,
}: {
  icon: Icon;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-center gap-4 rounded-panel border-2 border-dashed border-border-field bg-surface-paper px-5 py-6">
      <span
        aria-hidden="true"
        className="grid size-11 shrink-0 place-items-center rounded-pill border-2 border-dashed border-border-field bg-surface-raised"
      >
        <Glyph weight="bold" className="size-5 text-ink-muted" />
      </span>
      <p className="text-ink-muted">{children}</p>
    </div>
  );
}

// A page's facts in the header: a few figures with their words, in one even strip.
export function Facts({
  items,
}: {
  items: { value: number; label: string; cap?: number }[];
}) {
  return (
    <dl className="flex overflow-hidden rounded-panel border-2 border-border-strong bg-surface-raised">
      {items.map((f) => (
        <div
          key={f.label}
          className="flex min-w-22 flex-1 flex-col-reverse justify-end gap-0.5 border-l-2 border-border-subtle px-4 py-2.5 first:border-l-0"
        >
          <dt className="text-app-meta font-semibold text-ink-muted">
            {f.label}
          </dt>
          <dd className="font-display numeric text-app-title leading-none font-extrabold">
            {f.cap && f.value >= f.cap ? `${f.cap}+` : f.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

// A white card with an ink head, as Equipo's «Invitar a alguien».
export function Card({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <Region className="overflow-hidden rounded-panel border-2 border-border-strong bg-surface-raised">
      <div className="surface-inverse bg-surface-inverse px-5 py-4 sm:px-6">
        <RegionTitle className="font-display text-app-title font-extrabold text-ink-inverse">
          {title}
        </RegionTitle>
      </div>
      <div className="grid gap-5 p-5 sm:p-6">{children}</div>
    </Region>
  );
}

// A section's own parts (Catálogo's, Registro's): Facts whose figures are links, the current one in ink.
export function Parts({
  label,
  items,
}: {
  label: string;
  items: { href: string; label: string; value: number; current: boolean }[];
}) {
  return (
    <nav aria-label={label} className="w-full md:w-auto">
      <ul className="flex overflow-hidden rounded-panel border-2 border-border-strong bg-surface-raised">
        {items.map((s) => (
          <li
            key={s.href}
            className="min-w-24 flex-1 border-l-2 border-border-subtle first:border-l-0"
          >
            <Link
              href={s.href}
              aria-current={s.current ? "page" : undefined}
              className={cn(
                "flex h-full flex-col-reverse justify-end gap-0.5 px-4 py-2.5 whitespace-nowrap focus-visible:outline-3 focus-visible:-outline-offset-5 focus-visible:outline-focus",
                s.current
                  ? "surface-inverse bg-surface-inverse text-ink-inverse"
                  : "hover:bg-surface-sunken active:bg-surface-sunken",
              )}
            >
              <span className="text-app-meta font-semibold">{s.label}</span>
              <span className="font-display numeric text-app-title leading-none font-extrabold">
                {s.value}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

// Invitaciones' columns: the shop and the person, the address, and the state or the actions.
export const INVITATION_GRID =
  "lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1.5fr)_minmax(0,1.3fr)]";

export function Who({
  shopName,
  personName,
}: {
  shopName: string;
  personName: string;
}) {
  return (
    <div className="min-w-0">
      <p className="font-bold">{shopName}</p>
      <p className="text-app-label text-ink-muted">{personName}</p>
    </div>
  );
}
