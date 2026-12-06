import { CaretLeft, CaretRight } from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";
import { pageItems, type PageItem } from "@/lib/pages";
import { cn } from "@/lib/utils";
import { buttonVariants } from "./button";

type Pages = { page: number; pages: number; href: (page: number) => string };

// Phones: first, current, last, 2 px apart: one line of 44 px targets down to a 344 px screen. The current page in ink.
export function Pagination({ label, ...at }: Pages & { label: string }) {
  if (at.pages <= 1) return null;
  return (
    <nav aria-label={label}>
      <Row
        {...at}
        items={pageItems(at.pages, at.page, 0)}
        className="flex gap-0.5 sm:hidden"
      />
      <Row
        {...at}
        items={pageItems(at.pages, at.page, 1)}
        className="hidden gap-1 sm:flex"
      />
    </nav>
  );
}

function Row({
  items,
  className,
  ...at
}: Pages & { items: PageItem[]; className: string }) {
  return (
    <ul className={cn("items-center", className)}>
      <li>
        <Arrow {...at} to={at.page - 1} name="Página anterior">
          <CaretLeft weight="bold" aria-hidden="true" />
        </Arrow>
      </li>
      {items.map((item, i) =>
        item === "…" ? (
          <li
            key={`gap-${i}`}
            aria-hidden="true"
            className="inline-flex size-tap items-center justify-center font-bold text-ink-muted"
          >
            …
          </li>
        ) : (
          <li key={item}>
            <Link
              href={at.href(item)}
              aria-current={item === at.page ? "page" : undefined}
              aria-label={`Página ${item}`}
              className={cn(
                buttonVariants({
                  variant: item === at.page ? "ink" : "outline",
                  size: "icon",
                }),
                "numeric",
                item === at.page && "pointer-events-none",
              )}
            >
              {item}
            </Link>
          </li>
        ),
      )}
      <li>
        <Arrow {...at} to={at.page + 1} name="Página siguiente">
          <CaretRight weight="bold" aria-hidden="true" />
        </Arrow>
      </li>
    </ul>
  );
}

// Shown past either end too, greyed and inert, so the row never shifts.
function Arrow({
  to,
  name,
  pages,
  href,
  children,
}: Pages & { to: number; name: string; children: React.ReactNode }) {
  const arrow = buttonVariants({ variant: "ghost", size: "icon" });
  if (to < 1 || to > pages)
    return (
      <span
        aria-hidden="true"
        className={cn(
          arrow,
          "cursor-default text-ink-muted hover:no-underline active:bg-transparent",
        )}
      >
        {children}
      </span>
    );
  return (
    <Link href={href(to)} aria-label={name} className={arrow}>
      {children}
    </Link>
  );
}
