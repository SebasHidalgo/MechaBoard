import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { PageHeader } from "@/components/ui/page-header";
import { devRoutesEnabled, openOnPreview } from "@/lib/dev-routes";
import { Marker } from "./Marker";

export const metadata: Metadata = {
  title: "Dibujo de daños",
  robots: { index: false, follow: false },
};

export const instant = false;

export default async function Page() {
  await connection();
  if (!devRoutesEnabled() && !openOnPreview("/design/danos")) notFound();
  return (
    <main className="surface-app mx-auto grid min-h-svh max-w-6xl content-start gap-6 px-4 pt-6 pb-64 sm:px-6 sm:py-8 lg:px-8">
      <PageHeader
        title="Dibujo de daños"
        lead="Toque una parte, elija el daño y véalo marcado. Es una prueba: nada se guarda."
      />
      <Marker />
    </main>
  );
}
