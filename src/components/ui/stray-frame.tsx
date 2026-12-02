import Link from "next/link";
import { brand } from "@/lib/brand";

// Pages outside the app's shell (404, errors): the product's strip on top, the tag below.
export function StrayFrame({ children }: { children: React.ReactNode }) {
  return (
    <div className="surface-app flex min-h-svh flex-col">
      <header className="surface-inverse">
        <div className="mx-auto flex h-16 max-w-page items-center px-4 lg:px-8">
          <Link
            href="/"
            className="inline-flex min-h-tap items-center font-display text-[1.5rem] leading-none font-black text-accent font-stretch-125%"
          >
            {brand.name}
          </Link>
        </div>
        <div className="h-1.5 hazard" aria-hidden="true" />
      </header>
      <main className="flex flex-1 flex-col items-center justify-center px-4 py-10">
        {children}
      </main>
    </div>
  );
}
