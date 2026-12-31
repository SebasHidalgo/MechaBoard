import type { Metadata } from "next";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { BASE } from "../data";
import { Shell } from "../Shell";

export const metadata: Metadata = { title: "Igual que hoy" };

export default function Page() {
  return (
    <Shell ids={[25]}>
      <div className="grid justify-items-start gap-6">
        <PageHeader
          title="Esta sección sigue igual"
          lead="Recibir y Clientes ya existen en la app y F3 no las cambia, así que el prototipo no las repite."
          className="w-full"
        />
        <Link
          href={`${BASE}/pizarra`}
          className={buttonVariants({ size: "lg" })}
        >
          Volver a la pizarra
        </Link>
      </div>
    </Shell>
  );
}
