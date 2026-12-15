import { headers } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Button, buttonVariants } from "@/components/ui/button";
import { StrayCard, StrayFrame } from "@/components/ui/stray-frame";

// Why a page answers here, not by notFound() or redirect(): docs/f2.md, F2-F5 ("No blank pages").
export const NOT_FOUND_TITLE = "Página no encontrada";

function NotFoundCard({ inApp }: { inApp: boolean }) {
  return (
    <StrayCard
      mark="404"
      title="No encontramos esa página"
      actions={
        inApp ? (
          <Button asChild size="lg">
            <Link href="/app">Ir a Inicio</Link>
          </Button>
        ) : (
          <>
            <Button asChild size="lg">
              <Link href="/">Ir al inicio</Link>
            </Button>
            <Button asChild variant="outline" size="lg">
              <Link href="/entrar">Entrar a su taller</Link>
            </Button>
          </>
        )
      }
    >
      <p>Puede que el enlace esté mal escrito o que la página ya no exista.</p>
    </StrayCard>
  );
}

/** The 404 on its own: the site's, and Administración's for anyone not on its list. */
export function NotFoundPage() {
  return (
    <StrayFrame>
      <NotFoundCard inApp={false} />
    </StrayFrame>
  );
}

/** The 404 inside the app's shell: a customer or a vehicle not in this shop; its tab keeps the page's title. */
export function NotFoundHere() {
  return (
    <div className="grid justify-items-center py-6 md:py-10">
      <NotFoundCard inApp />
    </div>
  );
}

/** The router follows redirect(); a full load, whose 200 already left, follows its own refresh, saying where it goes. */
export async function moved(to: string, where: string) {
  // `to` goes into the refresh unquoted: only an address the server built, never one a request carried.
  const h = await headers();
  if (h.has("rsc") || h.has("next-action")) redirect(to);
  return (
    <div className="grid justify-items-start gap-4">
      <meta httpEquiv="refresh" content={`0;url=${to}`} />
      <p>{where}</p>
      <Link
        href={to}
        className={buttonVariants({ variant: "ink", size: "lg" })}
      >
        Seguir
      </Link>
    </div>
  );
}
