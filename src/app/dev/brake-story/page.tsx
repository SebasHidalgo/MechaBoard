import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { devRoutesEnabled } from "@/lib/dev-routes";
import { GlProbe } from "@/features/brake-story/GlProbe";
import { Story } from "./Story";

export const metadata: Metadata = {
  title: "Dev · brake story",
  robots: { index: false, follow: false },
};

// Gate is read per request; blocking is fine for a dev page.
export const instant = false;

export default async function Page() {
  await connection();
  if (!devRoutesEnabled()) notFound();
  return (
    <main className="bg-surface-sunken text-ink">
      <GlProbe />
      <section className="flex h-svh flex-col justify-end p-6 md:p-10">
        <p className="text-sm text-ink-muted">Ruta de desarrollo</p>
        <h1 className="text-4xl font-semibold md:text-6xl">
          Historia del freno
        </h1>
        <p className="mt-2 max-w-prose text-ink-muted">
          Baje para recorrer los seis capítulos. Suba para verlos al revés.
        </p>
      </section>
      <Story />
      <section className="flex h-svh items-center p-6 md:p-10">
        <p className="text-2xl font-semibold">Fin de la historia</p>
      </section>
    </main>
  );
}
