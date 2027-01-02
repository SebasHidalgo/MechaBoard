"use client";

import { CaretDown, Check } from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";
import { Popover } from "radix-ui";
import { Wordmark } from "@/components/ui/wordmark";
import { PersonMenu, menuPanel as panel, menuRow as row } from "../PersonMenu";
import { TopNav, type NavItem } from "../SectionNav";

type Shop = { shopId: string; shopName: string; roleLabel: string };

// The app's top bar: whose shop this is and the person's role in it, the sections from 768 px, and the person's menu.
export function ShellHeader({
  active,
  shops,
  person,
  nav,
}: {
  active: Shop;
  shops: Shop[];
  person: { name: string; email?: string };
  nav: NavItem[];
}) {
  return (
    <header className="top-bar sticky top-0 z-sticky border-b-2 border-border-strong bg-surface-paper">
      <div className="mx-auto flex h-16 max-w-(--shell) items-center gap-3 px-4 sm:px-6 md:gap-4 lg:px-8">
        {/* From md to lg the sections take the wordmark's room, so the shop's name keeps its own. */}
        <Link
          href="/app"
          className="hidden shrink-0 items-center sm:inline-flex md:hidden lg:inline-flex"
        >
          <Wordmark className="text-[1.625rem]" />
        </Link>
        <span
          aria-hidden="true"
          className="hidden h-8 w-0.5 bg-border-subtle sm:block md:hidden lg:block"
        />
        {shops.length > 1 ? (
          <ShopSwitcher active={active} shops={shops} />
        ) : (
          <ShopName shop={active} />
        )}
        {/* The sections sit beside the avatar: the menu's own auto margin has no space left to take. */}
        <div className="ml-auto flex shrink-0 items-center gap-2 md:gap-4">
          <TopNav items={nav} from="md" />
          <PersonMenu
            person={person}
            place={
              <>
                <span className="font-bold">{active.roleLabel}</span>
                <span className="text-ink-muted"> en {active.shopName}</span>
              </>
            }
            links={[
              { href: "/app/perfil", label: "Mi perfil", icon: "perfil" },
            ]}
          />
        </div>
      </div>
    </header>
  );
}

// The shop's name over the person's role in it; in the bar a long name ends in "…", the menu and Ajustes show it whole.
function ShopName({ shop }: { shop: Shop }) {
  return (
    <span className="grid min-w-0 text-left leading-tight">
      <span className="truncate text-app-field font-bold">{shop.shopName}</span>
      <span className="truncate text-app-meta font-semibold text-ink-muted">
        {shop.roleLabel}
      </span>
    </span>
  );
}

function ShopSwitcher({ active, shops }: { active: Shop; shops: Shop[] }) {
  return (
    <Popover.Root>
      <Popover.Trigger
        aria-label={`Taller: ${active.shopName}. Cambiar de taller`}
        className="-ml-2 flex min-h-tap min-w-0 cursor-pointer items-center gap-2 rounded-control px-2 py-1 hover:bg-surface-sunken focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus active:bg-surface-sunken"
      >
        <ShopName shop={active} />
        <CaretDown
          aria-hidden="true"
          weight="bold"
          className="size-5 shrink-0"
        />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="start"
          sideOffset={12}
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
                        <span className="block">{s.shopName}</span>
                        <span className="block text-app-meta font-normal text-ink-muted">
                          {s.roleLabel}
                        </span>
                      </span>
                      {current && (
                        <Check
                          aria-hidden="true"
                          weight="bold"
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
