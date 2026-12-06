"use client";

import { GearSix, House } from "@phosphor-icons/react/dist/ssr";
import type { Icon } from "@phosphor-icons/react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

// Icons by name: a server component cannot hand over a component.
export type NavItem = {
  href: string;
  label: string;
  icon: "home" | "settings";
};
const ICONS: Record<NavItem["icon"], Icon> = {
  home: House,
  settings: GearSix,
};

function useSections(items: NavItem[]) {
  const path = usePathname();
  return items.map((item) => ({
    ...item,
    Icon: ICONS[item.icon],
    // A section stays current on its inner pages (Ajustes → Equipo); Inicio only on itself.
    current:
      item.href === "/app"
        ? path === item.href
        : path === item.href || path.startsWith(`${item.href}/`),
  }));
}

// From 768 px: the sections as pills in the top bar, the current one vermilion.
export function TopNav({ items }: { items: NavItem[] }) {
  const nav = useSections(items);
  return (
    <nav aria-label="Secciones" className="ml-auto hidden md:block">
      <ul className="flex items-center gap-1">
        {nav.map(({ href, label, Icon, current }) => (
          <li key={href}>
            <Link
              href={href}
              aria-current={current ? "page" : undefined}
              className={cn(
                "flex min-h-tap items-center gap-2 rounded-pill border-2 pr-4 pl-3 font-bold transition-colors duration-(--duration-fast) ease-standard focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus",
                current
                  ? "border-border-strong bg-accent text-accent-ink"
                  : "border-transparent hover:bg-surface-sunken active:bg-surface-sunken",
              )}
            >
              <Icon
                aria-hidden="true"
                weight={current ? "fill" : "bold"}
                className="size-5"
              />
              {label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

// Phones: the sections at the thumb, always in view, only with two sections or more.
export function TabBar({ items }: { items: NavItem[] }) {
  const nav = useSections(items);
  if (nav.length < 2) return null;
  return (
    <nav
      aria-label="Secciones"
      className="fixed inset-x-0 bottom-0 z-sticky border-t-2 border-border-strong bg-surface-paper pb-[env(safe-area-inset-bottom)] md:hidden"
    >
      <ul className="mx-auto flex max-w-md">
        {nav.map(({ href, label, Icon, current }) => (
          <li key={href} className="flex-1">
            <Link
              href={href}
              aria-current={current ? "page" : undefined}
              className="group flex min-h-16 flex-col items-center justify-center gap-0.5 text-app-meta font-bold text-ink focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-focus"
            >
              <span
                className={cn(
                  "grid h-8 w-14 place-items-center rounded-pill border-[1.5px] group-active:bg-surface-sunken",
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
              </span>
              {label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
