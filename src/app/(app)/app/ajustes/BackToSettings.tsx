import { ChevronLeft } from "lucide-react";
import Link from "next/link";

// The way back from a page inside Ajustes: 44 px tall, the chevron and the word.
export function BackToSettings() {
  return (
    <Link
      href="/app/ajustes"
      className="-ml-2 inline-flex min-h-11 items-center gap-1 rounded-control px-2 font-semibold text-ink-muted hover:text-ink focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus"
    >
      <ChevronLeft aria-hidden="true" className="size-5" />
      Ajustes
    </Link>
  );
}
