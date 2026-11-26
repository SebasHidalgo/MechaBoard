"use client";

import { House, Settings, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

// The app's sections, decided by the layout from the person's role. Icons by name: a server
// component cannot hand over a component.
export type NavItem = {
  href: string;
  label: string;
  icon: "home" | "settings";
};
const ICONS: Record<NavItem["icon"], LucideIcon> = {
  home: House,
  settings: Settings,
};

// Wide screens: a rail on the left. Phones: a bar at the thumb, once there are two sections to
// move between (a single tab is not navigation).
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
        className="hidden w-56 shrink-0 border-r-2 border-border-subtle py-8 pr-5 pl-8 lg:block"
      >
        <ul className="grid gap-1">
          {nav.map(({ href, label, Icon, current }) => (
            <li key={href}>
              <Link
                href={href}
                aria-current={current ? "page" : undefined}
                className={cn(
                  "flex min-h-tap items-center gap-3 rounded-control px-3 font-bold transition-colors duration-(--duration-fast) ease-standard focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus",
                  current
                    ? "bg-surface-inverse text-ink-inverse"
                    : "hover:bg-surface-sunken",
                )}
              >
                <Icon
                  aria-hidden="true"
                  strokeWidth={2.5}
                  className={cn("size-5", current && "text-accent")}
                />
                {label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      {nav.length > 1 && (
        <nav
          aria-label="Secciones"
          className="surface-inverse fixed inset-x-0 bottom-0 z-sticky border-t-3 border-border-strong pb-[env(safe-area-inset-bottom)] lg:hidden"
        >
          <ul className="flex">
            {nav.map(({ href, label, Icon, current }) => (
              <li key={href} className="flex-1">
                <Link
                  href={href}
                  aria-current={current ? "page" : undefined}
                  className={cn(
                    "flex min-h-tap-lg flex-col items-center justify-center gap-0.5 text-app-meta font-bold",
                    current ? "text-accent" : "text-ink-inverse-muted",
                  )}
                >
                  <Icon
                    aria-hidden="true"
                    strokeWidth={2.5}
                    className="size-6"
                  />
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
