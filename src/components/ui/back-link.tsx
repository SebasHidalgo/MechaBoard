import { CaretLeft } from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";

// The way back from an inner page: 44 px tall, the caret and where it goes.
export function BackLink({
  href,
  children,
}: {
  href: string;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      data-back-link
      className="-ml-2 inline-flex min-h-11 items-center gap-1 rounded-pill px-2 font-bold text-ink-muted hover:text-ink focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus"
    >
      <CaretLeft aria-hidden="true" weight="bold" className="size-5" />
      {children}
    </Link>
  );
}
