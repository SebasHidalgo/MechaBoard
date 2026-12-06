"use client";

import { ShieldCheck, SignOut, User } from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";
import {
  useEffect,
  useRef,
  type FocusEvent,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from "react";
import { SIGN_OUT } from "@/shared/paths";

export const menuPanel =
  "z-popover w-[min(20rem,calc(100vw-2rem))] animate-pop-in rounded-panel border-2 border-border-strong bg-surface-paper p-2 text-ink shadow-lifted";
export const menuRow =
  "flex min-h-tap w-full cursor-pointer items-center gap-3 rounded-control px-3 py-2 text-left font-bold transition-colors duration-(--duration-fast) ease-standard hover:bg-surface active:bg-surface-sunken focus-visible:outline-3 focus-visible:outline-offset-1 focus-visible:outline-focus";

const ICONS = { perfil: User, seguridad: ShieldCheck };

function initials(name: string) {
  const words = name.trim().split(/\s+/).filter(Boolean);
  return ((words[0]?.[0] ?? "?") + (words[1]?.[0] ?? "")).toLocaleUpperCase(
    "es",
  );
}

// The person's menu, the app's and Administración's alike: a native disclosure (docs/forms.md), so it opens without scripts.
export function PersonMenu({
  person,
  place,
  links,
}: {
  person: { name: string; email?: string };
  place: ReactNode;
  links: { href: string; label: string; icon: keyof typeof ICONS }[];
}) {
  const details = useRef<HTMLDetailsElement>(null);
  const summary = useRef<HTMLElement>(null);
  const close = () => {
    if (details.current) details.current.open = false;
  };
  // Scripts only add what a disclosure lacks: a click elsewhere closes it.
  useEffect(() => {
    const away = (e: PointerEvent) => {
      if (details.current?.open && !details.current.contains(e.target as Node))
        close();
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, []);
  const onKeyDown = (e: KeyboardEvent<HTMLDetailsElement>) => {
    if (e.key !== "Escape" || !details.current?.open) return;
    e.preventDefault();
    close();
    summary.current?.focus();
  };
  // Focus moving to an element outside (Tab past the last entry) closes it; a click's blur names none in Safari and is the pointerdown's job.
  const onBlur = (e: FocusEvent<HTMLDetailsElement>) => {
    if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) close();
  };
  // A link's soft navigation keeps this header: the menu closes as a full load would.
  const onPanelClick = (e: MouseEvent<HTMLDivElement>) => {
    if ((e.target as Element).closest("a")) close();
  };

  return (
    <details
      ref={details}
      className="relative ml-auto shrink-0"
      onKeyDown={onKeyDown}
      onBlur={onBlur}
    >
      <summary
        ref={summary}
        aria-label={`Su cuenta: ${person.name}`}
        className="grid size-tap cursor-pointer list-none place-items-center rounded-full bg-surface-inverse font-display text-[1.125rem] font-extrabold text-ink-inverse transition-colors duration-(--duration-fast) select-none hover:bg-surface-inverse-hover focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus [&::-webkit-details-marker]:hidden"
      >
        {initials(person.name)}
      </summary>
      <div
        className={`${menuPanel} absolute top-[calc(100%+0.75rem)] right-0`}
        onClick={onPanelClick}
      >
        <div className="border-b-[1.5px] border-border-subtle px-3 pt-2 pb-3">
          <p className="truncate font-display text-app-title font-extrabold">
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
                <Icon aria-hidden="true" weight="bold" className="size-5" />
                {l.label}
              </Link>
            );
          })}
          {/* A full page load: nothing of this person's pages stays (src/app/auth/salir). */}
          <form action={SIGN_OUT} method="post">
            <button type="submit" className={menuRow}>
              <SignOut aria-hidden="true" weight="bold" className="size-5" />
              Cerrar sesión
            </button>
          </form>
        </div>
      </div>
    </details>
  );
}
