"use client";

import { type NavItem, TabBar, TopNav } from "../../SectionNav";
import { Wordmark } from "@/components/ui/wordmark";
import { cn } from "@/lib/utils";
import { BASE, person, SHOP } from "./data";
import { ProtoBar } from "./ProtoBar";
import { useActing } from "./store";

// The app's shell as F3 leaves it: «Pizarra» in Inicio's place (R25); sections outside F3 stay on this page.
export function Shell({
  ids,
  wide = false,
  children,
}: {
  ids: number[];
  wide?: boolean;
  children: React.ReactNode;
}) {
  const me = person(useActing(false).id)!;
  const office = me.role !== "mecanico";
  const items: NavItem[] = [
    {
      href: `${BASE}/pizarra`,
      label: "Pizarra",
      icon: "board",
      also: [`${BASE}/ordenes`],
    },
    ...(office
      ? ([
          { href: `${BASE}/igual#recibir`, label: "Recibir", icon: "receive" },
          {
            href: `${BASE}/igual#clientes`,
            label: "Clientes",
            icon: "customers",
          },
        ] satisfies NavItem[])
      : []),
    { href: `${BASE}/aparatos`, label: "Ajustes", icon: "settings" },
  ];
  const width = wide ? "max-w-[90rem]" : "max-w-6xl";
  return (
    <div className="flex min-h-svh flex-col">
      <ProtoBar ids={ids} roles />
      <header className="top-bar sticky top-0 z-sticky border-b-2 border-border-strong bg-surface-paper">
        <div
          className={cn(
            "mx-auto flex h-16 items-center gap-3 px-4 sm:px-6 md:gap-4 lg:px-8",
            width,
          )}
        >
          <span className="hidden shrink-0 lg:inline-flex">
            <Wordmark className="text-[1.625rem]" />
          </span>
          <span
            aria-hidden="true"
            className="hidden h-8 w-0.5 bg-border-subtle lg:block"
          />
          <span className="grid min-w-0 leading-tight">
            <span className="truncate text-app-field font-bold">{SHOP}</span>
            <span className="truncate text-app-meta font-semibold text-ink-muted">
              {me.roleLabel}
            </span>
          </span>
          <div className="ml-auto flex shrink-0 items-center gap-2 md:gap-4">
            <TopNav items={items} from="md" />
            <span
              aria-label={me.name}
              role="img"
              className="grid size-11 place-items-center rounded-pill border-2 border-border-strong bg-surface-inverse font-display text-app-heading font-extrabold text-ink-inverse"
            >
              {me.name[0]}
            </span>
          </div>
        </div>
      </header>
      <main
        className={cn(
          "mx-auto w-full min-w-0 flex-1 px-4 pt-5 pb-28 sm:px-6 md:pt-8 md:pb-16 lg:px-8",
          width,
        )}
      >
        {children}
      </main>
      <TabBar items={items} from="md" />
    </div>
  );
}
