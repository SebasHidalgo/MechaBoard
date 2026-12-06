import Link from "next/link";
import { Wordmark } from "@/components/ui/wordmark";

// Pages outside the app's shell (404, errors): the product's paper bar on top, the card below.
export function StrayFrame({ children }: { children: React.ReactNode }) {
  return (
    <div className="surface-app flex min-h-svh flex-col">
      <header className="border-b-2 border-border-strong bg-surface-paper">
        <div className="mx-auto flex h-16 max-w-page items-center px-4 lg:px-8">
          <Link href="/" className="inline-flex min-h-tap items-center">
            <Wordmark className="text-[1.75rem]" />
          </Link>
        </div>
      </header>
      <main className="flex flex-1 flex-col items-center justify-center px-4 py-10">
        {children}
      </main>
    </div>
  );
}
