import type { Metadata } from "next";
import { Suspense } from "react";
import { CostaRica } from "@/features/landing/CostaRica";
import { Demo } from "@/features/landing/Demo";
import { Footer } from "@/features/landing/Footer";
import { Hero } from "@/features/landing/Hero";
import { HeroBoard } from "@/features/landing/HeroBoard";
import { loaderScript } from "@/features/landing/loader";
import { MobileCta } from "@/features/landing/MobileCta";
import { Pricing } from "@/features/landing/Pricing";
import { Reveal } from "@/features/landing/Reveal";
import { ShopSees } from "@/features/landing/ShopSees";
import { Story } from "@/features/landing/Story";
import { brand } from "@/lib/brand";
import { PILOT_FIELDS } from "@/lib/pilot";
import {
  PilotFieldError,
  PilotRefused,
  PilotSent,
  PilotToken,
} from "./PilotForm";

const description =
  "Software para talleres mecánicos en Costa Rica: ingreso con fotos, pizarra de órdenes, cotización con IVA aprobada desde WhatsApp y avisos al cliente con un toque.";

export const metadata: Metadata = {
  title: `${brand.name} · ${brand.tagline}`,
  description,
  alternates: { canonical: "/" },
  openGraph: {
    title: brand.name,
    description: brand.tagline,
    locale: "es_CR",
    type: "website",
  },
};

export default function Page({ searchParams }: PageProps<"/">) {
  return (
    <main>
      {/* Dev and previews only, until Guillermo picks one; it runs before the hero paints. */}
      {process.env.NEXT_PUBLIC_VERCEL_ENV !== "production" && (
        <script dangerouslySetInnerHTML={{ __html: loaderScript() }} />
      )}
      <Hero board={<HeroBoard />} />
      <Story />
      <ShopSees />
      <CostaRica />
      <Pricing />
      {/* Static, so links land on it and typing is never replaced; the token streams in. */}
      <div id="demo">
        <Demo
          formToken={
            <Suspense fallback={null}>
              <PilotToken />
            </Suspense>
          }
          sentBefore={
            <Suspense fallback={null}>
              <PilotSent searchParams={searchParams} />
            </Suspense>
          }
          errorsBefore={Object.fromEntries(
            PILOT_FIELDS.map((name) => [
              name,
              <Suspense key={name} fallback={null}>
                <PilotFieldError name={name} searchParams={searchParams} />
              </Suspense>,
            ]),
          )}
        />
      </div>
      <Suspense fallback={null}>
        <PilotRefused searchParams={searchParams} />
      </Suspense>
      <Footer />
      <MobileCta />
      {/* Last, so it runs once every section above has hydrated. */}
      <Reveal />
    </main>
  );
}
