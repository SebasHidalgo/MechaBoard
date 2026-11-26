import type { Metadata } from "next";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { brand } from "@/lib/brand";

export const metadata: Metadata = {
  title: "Página no encontrada",
  robots: { index: false },
};

// A missing page, on the landing or in the app: a tag with nothing on it.
export default function NotFound() {
  return (
    <main className="surface-app flex min-h-svh flex-col items-center justify-center px-4 py-10">
      <article className="relative w-full max-w-md rounded-panel border-3 border-border-strong bg-surface-raised px-5 pt-9 pb-6 sm:px-7">
        <span
          aria-hidden="true"
          className="absolute top-3 left-1/2 size-4 -translate-x-1/2 rounded-full border-3 border-border-strong bg-surface"
        />
        <p className="text-app-label font-bold tracking-[0.14em] text-ink-muted uppercase">
          Error 404 · {brand.name}
        </p>
        <h1 className="mt-2 font-display text-app-hero font-black tracking-tight text-balance font-stretch-88%">
          No encontramos esa página
        </h1>
        <p className="mt-3 text-ink-muted">
          Puede que el enlace esté mal escrito o que la página ya no exista.
        </p>
        <div className="mt-6 grid gap-2">
          <Button asChild size="lg">
            <Link href="/app">Ir a su taller</Link>
          </Button>
          <Button asChild variant="ghost" size="sm">
            <Link href="/">Ir a la página principal</Link>
          </Button>
        </div>
      </article>
    </main>
  );
}
