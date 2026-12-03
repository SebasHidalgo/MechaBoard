"use client";

import { Check, ChevronDown, LogOut, Plus, UserRound } from "lucide-react";
import Link from "next/link";
import { Popover } from "radix-ui";
import { brand } from "@/lib/brand";
import { SIGN_OUT } from "@/shared/paths";

type Shop = { shopId: string; shopName: string; roleLabel: string };

const panel =
  "z-popover w-[min(20rem,calc(100vw-2rem))] rounded-control border-3 border-border-strong bg-surface-raised p-2 text-ink shadow-lifted";
const row =
  "flex min-h-tap w-full cursor-pointer items-center gap-3 rounded-chip px-3 py-2 text-left font-semibold transition-colors duration-(--duration-fast) ease-standard hover:bg-accent focus-visible:outline-3 focus-visible:outline-offset-1 focus-visible:outline-focus";

// The app's top bar: whose shop this is, the way to another shop, and the person's menu.
export function ShellHeader({
  active,
  shops,
  person,
  canCreate,
}: {
  active: Shop;
  shops: Shop[];
  person: { name: string; email?: string };
  canCreate: boolean;
}) {
  return (
    <header className="surface-inverse sticky top-0 z-sticky">
      <div className="mx-auto flex h-16 max-w-page items-center gap-3 px-4 lg:px-8">
        <Link
          href="/app"
          className="hidden items-center font-display text-[1.5rem] leading-none font-black text-accent font-stretch-125% sm:inline-flex"
        >
          {brand.name}
        </Link>
        <span
          aria-hidden="true"
          className="hidden h-7 w-0.5 bg-border-inverse sm:block"
        />
        {shops.length > 1 ? (
          <ShopSwitcher active={active} shops={shops} />
        ) : (
          <p className="min-w-0 truncate font-display text-app-title font-black font-stretch-88%">
            {active.shopName}
          </p>
        )}
        <PersonMenu person={person} active={active} canCreate={canCreate} />
      </div>
      <div className="h-1.5 hazard" aria-hidden="true" />
    </header>
  );
}

function ShopSwitcher({ active, shops }: { active: Shop; shops: Shop[] }) {
  return (
    <Popover.Root>
      <Popover.Trigger
        aria-label={`Taller: ${active.shopName}. Cambiar de taller`}
        className="flex min-h-tap min-w-0 cursor-pointer items-center gap-1.5 rounded-control px-1 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus"
      >
        <span className="truncate font-display text-app-title font-black font-stretch-88%">
          {active.shopName}
        </span>
        <ChevronDown
          aria-hidden="true"
          strokeWidth={2.5}
          className="size-5 shrink-0 text-accent"
        />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="start"
          sideOffset={18}
          collisionPadding={16}
          className={panel}
        >
          <p className="px-3 pt-1 pb-2 text-app-meta font-bold tracking-[0.12em] text-ink-muted uppercase">
            Sus talleres
          </p>
          <ul>
            {shops.map((s) => {
              const current = s.shopId === active.shopId;
              return (
                <li key={s.shopId}>
                  <form action="/auth/taller" method="post">
                    <input type="hidden" name="shopId" value={s.shopId} />
                    <button
                      type="submit"
                      aria-current={current || undefined}
                      className={row}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate">{s.shopName}</span>
                        <span className="block text-app-meta font-normal text-ink-muted">
                          {s.roleLabel}
                        </span>
                      </span>
                      {current && (
                        <Check
                          aria-hidden="true"
                          strokeWidth={3}
                          className="size-5 shrink-0"
                        />
                      )}
                    </button>
                  </form>
                </li>
              );
            })}
          </ul>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

function initials(name: string) {
  const words = name.trim().split(/\s+/);
  return (words[0][0] + (words[1]?.[0] ?? "")).toUpperCase();
}

function PersonMenu({
  person,
  active,
  canCreate,
}: {
  person: { name: string; email?: string };
  active: Shop;
  canCreate: boolean;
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
          className={panel}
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
            <p className="mt-2 text-app-label">
              <span className="font-bold">{active.roleLabel}</span>
              <span className="text-ink-muted"> en {active.shopName}</span>
            </p>
          </div>
          <div className="pt-2">
            <Link href="/app/perfil" className={row}>
              <UserRound
                aria-hidden="true"
                strokeWidth={2.5}
                className="size-5"
              />
              Mi perfil
            </Link>
            {canCreate && (
              // A plain link: leaving the shop's pages loads a new document (docs/tenancy.md).
              <a href="/crear-taller" className={row}>
                <Plus aria-hidden="true" strokeWidth={2.5} className="size-5" />
                Crear otro taller
              </a>
            )}
            {/* A full page load: nothing of this person's pages stays (src/app/auth/salir). */}
            <form action={SIGN_OUT} method="post">
              <button type="submit" className={row}>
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
