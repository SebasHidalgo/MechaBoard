import Link from "next/link";
import { Wordmark } from "@/components/ui/wordmark";
import { cn } from "@/lib/utils";

// Pages outside the app's shell (404, errors): the product's paper bar on top, the card below.
export function StrayFrame({ children }: { children: React.ReactNode }) {
  return (
    <div className="surface-app flex min-h-svh flex-col">
      <header className="border-b-2 border-border-strong bg-surface-paper">
        <div className="mx-auto flex h-16 max-w-6xl items-center px-4 sm:px-6 lg:px-8">
          <Link href="/" className="inline-flex min-h-tap items-center">
            <Wordmark className="text-[1.75rem]" />
          </Link>
        </div>
      </header>
      <main className="flex flex-1 flex-col items-center justify-center px-4 py-10 sm:px-6">
        {children}
      </main>
    </div>
  );
}

// What went wrong: its mark on an ink panel (a band on phones), the words and two even actions beside it.
export function StrayCard({
  mark,
  danger = false,
  title,
  children,
  actions,
}: {
  mark: React.ReactNode;
  danger?: boolean;
  title: string;
  children: React.ReactNode;
  actions: React.ReactNode;
}) {
  return (
    <article
      className={cn(
        "grid w-full max-w-3xl overflow-hidden rounded-panel border-2 bg-surface-raised md:grid-cols-[15rem_minmax(0,1fr)]",
        danger ? "border-danger" : "border-border-strong",
      )}
    >
      <div
        aria-hidden="true"
        className="surface-inverse grid min-h-28 place-items-center bg-surface-inverse px-6 py-5 font-display text-[4.5rem] leading-none font-black text-ink-inverse md:text-[5.5rem]"
      >
        {mark}
      </div>
      <div className="px-6 pt-7 pb-6 sm:px-8 sm:pt-9 sm:pb-8">
        <h1 className="font-display text-app-hero font-extrabold text-balance">
          {title}
        </h1>
        <div className="mt-3 grid gap-3 text-ink-muted">{children}</div>
        <div className="mt-7 grid gap-2 sm:grid-cols-2">{actions}</div>
      </div>
    </article>
  );
}
