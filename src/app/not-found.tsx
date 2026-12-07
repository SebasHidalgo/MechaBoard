import type { Metadata } from "next";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { StrayCard, StrayFrame } from "@/components/ui/stray-frame";

export const metadata: Metadata = {
  title: "Página no encontrada",
  robots: { index: false },
};

// A missing page, on the landing or in the app: the start first, then the way in.
export default function NotFound() {
  return (
    <StrayFrame>
      <StrayCard
        mark="404"
        title="No encontramos esa página"
        actions={
          <>
            <Button asChild size="lg">
              <Link href="/">Ir al inicio</Link>
            </Button>
            <Button asChild variant="outline" size="lg">
              <Link href="/entrar">Entrar a su taller</Link>
            </Button>
          </>
        }
      >
        <p>
          Puede que el enlace esté mal escrito o que la página ya no exista.
        </p>
      </StrayCard>
    </StrayFrame>
  );
}
