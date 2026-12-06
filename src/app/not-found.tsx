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
      <article className="w-full max-w-md rounded-panel border-2 border-border-strong bg-surface-raised px-6 pt-7 pb-6 sm:px-8 sm:pt-9 sm:pb-8">
        <h1 className="font-display text-app-hero font-extrabold text-balance">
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
