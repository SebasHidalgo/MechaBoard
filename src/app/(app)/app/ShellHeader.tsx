"use client";

import { Check, ChevronDown } from "lucide-react";
import Link from "next/link";
import { Popover } from "radix-ui";
import { brand } from "@/lib/brand";
import { PersonMenu, menuPanel as panel, menuRow as row } from "../PersonMenu";

type Shop = { shopId: string; shopName: string; roleLabel: string };

// The app's top bar: whose shop this is, the way to another shop, and the person's menu.
export function ShellHeader({
  active,
  shops,
  person,
}: {
  active: Shop;
  shops: Shop[];
  person: { name: string; email?: string };
}) {
  return (
    <header className="surface-inverse top-bar sticky top-0 z-sticky">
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
        <PersonMenu
          person={person}
          place={
            <>
              <span className="font-bold">{active.roleLabel}</span>
              <span className="text-ink-muted"> en {active.shopName}</span>
            </>
          }
          links={[{ href: "/app/perfil", label: "Mi perfil", icon: "perfil" }]}
        />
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
