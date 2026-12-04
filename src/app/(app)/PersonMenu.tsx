"use client";

import { LogOut, ShieldCheck, UserRound } from "lucide-react";
import Link from "next/link";
import { Popover } from "radix-ui";
import type { ReactNode } from "react";
import { SIGN_OUT } from "@/shared/paths";

export const menuPanel =
  "z-popover w-[min(20rem,calc(100vw-2rem))] rounded-control border-3 border-border-strong bg-surface-raised p-2 text-ink shadow-lifted";
export const menuRow =
  "flex min-h-tap w-full cursor-pointer items-center gap-3 rounded-chip px-3 py-2 text-left font-semibold transition-colors duration-(--duration-fast) ease-standard hover:bg-accent focus-visible:outline-3 focus-visible:outline-offset-1 focus-visible:outline-focus";

const ICONS = { perfil: UserRound, seguridad: ShieldCheck };

function initials(name: string) {
  const words = name.trim().split(/\s+/).filter(Boolean);
  return ((words[0]?.[0] ?? "?") + (words[1]?.[0] ?? "")).toLocaleUpperCase(
    "es",
  );
}

// The person's menu, the app's and Administración's alike: who is in, their own pages, and signing out.
export function PersonMenu({
  person,
  place,
  links,
}: {
  person: { name: string; email?: string };
  place: ReactNode;
  links: { href: string; label: string; icon: keyof typeof ICONS }[];
}) {
  return (
    <Popover.Root>
      <Popover.Trigger
        aria-label={`Su cuenta: ${person.name}`}
        className="ml-auto grid size-tap shrink-0 cursor-pointer place-items-center rounded-full border-2 border-ink-inverse bg-accent font-bold text-accent-ink focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus"
      >
        {initials(person.name)}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="end"
          sideOffset={18}
          collisionPadding={16}
          className={menuPanel}
        >
          <div className="border-b-2 border-border-subtle px-3 pt-2 pb-3">
            <p className="truncate font-display text-app-title font-black font-stretch-88%">
              {person.name}
            </p>
            {person.email && (
              <p className="truncate text-app-label text-ink-muted">
                {person.email}
              </p>
            )}
            <p className="mt-2 text-app-label">{place}</p>
          </div>
          <div className="pt-2">
            {links.map((l) => {
              const Icon = ICONS[l.icon];
              return (
                <Link key={l.href} href={l.href} className={menuRow}>
                  <Icon
                    aria-hidden="true"
                    strokeWidth={2.5}
                    className="size-5"
                  />
                  {l.label}
                </Link>
              );
            })}
            {/* A full page load: nothing of this person's pages stays (src/app/auth/salir). */}
            <form action={SIGN_OUT} method="post">
              <button type="submit" className={menuRow}>
                <LogOut
                  aria-hidden="true"
                  strokeWidth={2.5}
                  className="size-5"
                />
                Cerrar sesión
              </button>
            </form>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
