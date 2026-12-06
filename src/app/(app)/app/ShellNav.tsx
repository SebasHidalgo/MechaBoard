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

// A rail on wide screens; on phones a bar at the thumb, only with two sections or more.
export function ShellNav({ items }: { items: NavItem[] }) {
  const path = usePathname();
  const nav = items.map((item) => ({
    ...item,
    Icon: ICONS[item.icon],
    // A section stays current on its inner pages (Ajustes → Equipo); Inicio only on itself.
    current:
      item.href === "/app"
        ? path === item.href
        : path === item.href || path.startsWith(`${item.href}/`),
  }));
  return (
    <>
      <nav
        aria-label="Secciones"
        className="hidden w-60 shrink-0 border-r-2 border-border-subtle py-8 pr-5 pl-6 lg:block"
      >
        <ul className="grid gap-1">
          {nav.map(({ href, label, Icon, current }) => (
            <li key={href}>
              <Link
                href={href}
                aria-current={current ? "page" : undefined}
                className={cn(
                  "flex min-h-tap items-center gap-3 rounded-pill py-1 pr-4 pl-1 font-bold transition-colors duration-(--duration-fast) ease-standard focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus",
                  current ? "bg-surface-paper" : "hover:bg-surface-sunken",
                )}
              >
                <span
                  className={cn(
                    "grid h-9 w-12 place-items-center rounded-pill border-[1.5px]",
                    current
                      ? "border-border-strong bg-accent"
                      : "border-transparent",
                  )}
                >
                  <Icon
                    aria-hidden="true"
                    weight={current ? "fill" : "bold"}
                    className="size-5"
                  />
                </span>
                {label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      {nav.length > 1 && (
        <nav
          aria-label="Secciones"
          className="fixed inset-x-0 bottom-0 z-sticky border-t-2 border-border-strong bg-surface-paper pb-[env(safe-area-inset-bottom)] lg:hidden"
        >
          <ul className="flex">
            {nav.map(({ href, label, Icon, current }) => (
              <li key={href} className="flex-1">
                <Link
                  href={href}
                  aria-current={current ? "page" : undefined}
                  className={cn(
                    "group flex min-h-16 flex-col items-center justify-center gap-0.5 text-app-meta font-bold text-ink",
                  )}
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
      )}
    </>
  );
}
