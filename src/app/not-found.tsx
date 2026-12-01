import type { Metadata } from "next";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { StrayFrame } from "@/components/ui/stray-frame";

export const metadata: Metadata = {
  title: "Página no encontrada",
  robots: { index: false },
};

// A missing page, on the landing or in the app: the start first, then the way in.
export default function NotFound() {
  return (
    <StrayFrame>
      <article className="relative w-full max-w-md rounded-panel border-3 border-border-strong bg-surface-raised px-5 pt-12 pb-6 sm:px-7">
        <span
          aria-hidden="true"
          className="absolute top-3 left-1/2 size-4 -translate-x-1/2 rounded-full border-3 border-border-strong bg-surface"
        />
        <h1 className="font-display text-app-hero font-black tracking-tight text-balance font-stretch-88%">
          No encontramos esa página
        </h1>
        <p className="mt-3 text-ink-muted">
          Puede que el enlace esté mal escrito o que la página ya no exista.
        </p>
        <div className="mt-6 grid gap-2">
          <Button asChild size="lg">
            <Link href="/">Ir al inicio</Link>
          </Button>
          <Button asChild variant="outline" size="lg">
            <Link href="/entrar">Entrar a su taller</Link>
          </Button>
        </div>
      </article>
    </StrayFrame>
  );
}
