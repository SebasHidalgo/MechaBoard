import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Story } from "./Story";

export const metadata: Metadata = {
  title: "Dev · brake story",
  robots: { index: false, follow: false },
};

export default function Page() {
  // Read at build time for production builds; dev reads it per request.
  if (process.env.ENABLE_DEV_ROUTES !== "1") notFound();
  return (
    <main className="bg-neutral-100 text-neutral-900">
      <section className="flex h-svh flex-col justify-end p-6 md:p-10">
        <p className="text-sm text-neutral-600">Ruta de desarrollo</p>
        <h1 className="text-4xl font-semibold md:text-6xl">
          Historia del freno
        </h1>
        <p className="mt-2 max-w-prose text-neutral-700">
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
