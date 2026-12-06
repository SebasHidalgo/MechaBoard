"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const SECTIONS = [
  { href: "/admin", label: "Solicitudes" },
  { href: "/admin/invitaciones", label: "Invitaciones" },
  { href: "/admin/talleres", label: "Talleres" },
  { href: "/admin/registro", label: "Registro" },
];

// Invitar is part of Invitaciones; Solicitudes is current only on itself.
const isCurrent = (path: string, href: string) =>
  href === "/admin"
    ? path === href
    : path === href ||
      path.startsWith(`${href}/`) ||
      (href === "/admin/invitaciones" && path === "/admin/invitar");

// A rail on wide screens, a strip of tabs under the bar on phones.
export function AdminNav({ variant }: { variant: "rail" | "tabs" }) {
  const path = usePathname();
  if (variant === "tabs")
    return (
      <nav
        aria-label="Secciones"
        className="border-b-2 border-border-subtle bg-surface-paper lg:hidden"
      >
        <ul className="flex">
          {SECTIONS.map(({ href, label }) => {
            const current = isCurrent(path, href);
            return (
              <li key={href} className="min-w-0 flex-1">
                <Link
                  href={href}
                  aria-current={current ? "page" : undefined}
                  className={cn(
                    "flex min-h-tap-lg items-center justify-center border-b-4 px-1 text-app-label font-bold focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-focus",
                    current
                      ? "border-accent text-ink"
                      : "border-transparent text-ink-muted",
                  )}
                >
                  <span className="truncate">{label}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    );
  return (
    <nav aria-label="Secciones" className="grid gap-1">
      <ul className="grid gap-1">
        {SECTIONS.map(({ href, label }) => {
          const current = isCurrent(path, href);
          return (
            <li key={href}>
              <Link
                href={href}
                aria-current={current ? "page" : undefined}
                className={cn(
                  "flex min-h-tap items-center rounded-pill border-[1.5px] px-4 font-bold transition-colors duration-(--duration-fast) ease-standard focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus",
                  current
                    ? "border-border-strong bg-accent text-accent-ink"
                    : "border-transparent hover:bg-surface-sunken active:bg-surface-sunken",
                )}
              >
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
