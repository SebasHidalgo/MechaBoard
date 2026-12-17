"use client";

import {
  AddressBook,
  CarProfile,
  ClipboardText,
  EnvelopeSimple,
  GearSix,
  House,
  ListChecks,
  Storefront,
} from "@phosphor-icons/react/dist/ssr";
import type { Icon } from "@phosphor-icons/react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

// Icons by name: a server component cannot hand over a component.
const ICONS = {
  home: House,
  customers: AddressBook,
  receive: CarProfile,
  settings: GearSix,
  requests: ClipboardText,
  invitations: EnvelopeSimple,
  shops: Storefront,
  log: ListChecks,
} satisfies Record<string, Icon>;

// `exact`: current only on itself (a frame's first page); `also`: other pages it holds, and theirs (Invitar under Invitaciones).
export type NavItem = {
  href: string;
  label: string;
  icon: keyof typeof ICONS;
  exact?: boolean;
  also?: string[];
  // «En curso» on «Recibir» (F2-F5): shown above zero.
  count?: number;
};

// The count as seen beside a section; a screen reader hears it in the link's name (named).
function Count({ count, className }: { count?: number; className: string }) {
  if (!count) return null;
  return (
    <span
      aria-hidden="true"
      className={cn(
        "grid h-5 min-w-5 place-items-center rounded-pill bg-surface-inverse px-1.5 numeric text-app-meta leading-none font-bold text-ink-inverse",
        className,
      )}
    >
      {count > 99 ? "99+" : count}
    </span>
  );
}

const named = (label: string, count?: number) =>
  count ? `${label}, ${count} en curso` : undefined;

// The width from which the sections sit in the top bar; below it, the tab bar.
type From = "md" | "lg";
const TOP = { md: "hidden md:block", lg: "hidden lg:block" };
const BAR = { md: "md:hidden", lg: "lg:hidden" };

function useSections(items: NavItem[]) {
  const path = usePathname();
  return items.map((item) => ({
    ...item,
    Icon: ICONS[item.icon],
    current: item.exact
      ? path === item.href
      : path === item.href ||
        path.startsWith(`${item.href}/`) ||
        !!item.also?.some((a) => path === a || path.startsWith(`${a}/`)),
  }));
}

// From `from`: the sections as pills in the top bar, the current one vermilion.
export function TopNav({ items, from }: { items: NavItem[]; from: From }) {
  const nav = useSections(items);
  // From 768 to 1279 px the bar is shared with the shop's name: each pill its icon over its name, as in the tab bar (F2-H2).
  const compact = from === "md";
  return (
    <nav aria-label="Secciones" className={TOP[from]}>
      <ul className="flex items-center gap-1">
        {nav.map(({ href, label, Icon, current, count }) => (
          <li key={href}>
            <Link
              href={href}
              aria-current={current ? "page" : undefined}
              aria-label={named(label, count)}
              className={cn(
                "flex min-h-tap items-center rounded-pill border-2 font-bold transition-colors duration-(--duration-fast) ease-standard focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus",
                compact
                  ? "flex-col justify-center gap-0.5 px-3 py-1 text-app-meta xl:flex-row xl:gap-2 xl:py-0 xl:pr-4 xl:pl-3 xl:text-app-body"
                  : "gap-2 pr-4 pl-3",
                current
                  ? "border-border-strong bg-accent text-accent-ink"
                  : "border-transparent hover:bg-surface-sunken active:bg-surface-sunken",
              )}
            >
              <span className="relative">
                <Icon
                  aria-hidden="true"
                  weight={current ? "fill" : "bold"}
                  className="size-5"
                />
                {compact && (
                  <Count
                    count={count}
                    className="absolute -top-2 -right-3.5 xl:hidden"
                  />
                )}
              </span>
              {label}
              <Count
                count={count}
                className={cn("-mr-1", compact && "hidden xl:grid")}
              />
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

// Below `from`: the sections at the thumb, in view but under `hiddenUnder` (a flow with its own bar), with two sections or more.
export function TabBar({
  items,
  from,
  hiddenUnder = [],
}: {
  items: NavItem[];
  from: From;
  hiddenUnder?: string[];
}) {
  const nav = useSections(items);
  const path = usePathname();
  if (nav.length < 2 || hiddenUnder.some((p) => path.startsWith(p)))
    return null;
  return (
    <nav
      data-tab-bar
      aria-label="Secciones"
      className={cn(
        "fixed inset-x-0 bottom-0 z-sticky border-t-2 border-border-strong bg-surface-paper pb-[env(safe-area-inset-bottom)]",
        BAR[from],
      )}
    >
      <ul
        className={cn("mx-auto flex", nav.length > 2 ? "max-w-xl" : "max-w-md")}
      >
        {nav.map(({ href, label, Icon, current, count }) => (
          <li key={href} className="min-w-0 flex-1">
            <Link
              href={href}
              aria-current={current ? "page" : undefined}
              aria-label={named(label, count)}
              className="group flex min-h-16 flex-col items-center justify-center gap-0.5 px-0.5 text-app-meta font-bold text-ink focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-focus"
            >
              <span
                className={cn(
                  "relative grid h-8 w-14 place-items-center rounded-pill border-[1.5px] group-active:bg-surface-sunken",
                  current
                    ? "border-border-strong bg-accent group-active:bg-accent-press"
                    : "border-transparent",
                )}
              >
                <Icon
                  aria-hidden="true"
                  weight={current ? "fill" : "bold"}
                  className="size-5.5"
                />
                <Count count={count} className="absolute -top-2 -right-1.5" />
              </span>
              <span className="max-w-full truncate">{label}</span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
