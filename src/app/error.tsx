"use client";

import Link from "next/link";
import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import { brand } from "@/lib/brand";

// Something broke while rendering: say so in plain words, offer to try again, never show the error.
export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(
      JSON.stringify({ event: "page.error", digest: error.digest ?? null }),
    );
  }, [error]);
  return (
    <main className="surface-app flex min-h-svh flex-col items-center justify-center px-4 py-10">
      <article className="relative w-full max-w-md rounded-panel border-3 border-danger bg-surface-raised px-5 pt-9 pb-6 sm:px-7">
        <span
          aria-hidden="true"
          className="absolute top-3 left-1/2 size-4 -translate-x-1/2 rounded-full border-3 border-danger bg-surface"
        />
        <p className="text-app-label font-bold tracking-[0.14em] text-danger uppercase">
          Algo falló · {brand.name}
        </p>
        <h1 className="mt-2 font-display text-app-hero font-black tracking-tight text-balance font-stretch-88%">
          No pudimos mostrar esta página
        </h1>
        <p className="mt-3 text-ink-muted">
          Fue un error de nuestro lado, no suyo. Intente de nuevo; si sigue
          pasando, avísenos.
        </p>
        <div className="mt-6 grid gap-2">
          <Button type="button" size="lg" onClick={reset}>
            Intentar de nuevo
          </Button>
          <Button asChild variant="ghost" size="sm">
            <Link href="/app">Ir a su taller</Link>
          </Button>
        </div>
      </article>
    </main>
  );
}
