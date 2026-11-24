import type { Metadata } from "next";
import { CostaRica } from "@/features/landing/CostaRica";
import { Demo } from "@/features/landing/Demo";
import { Footer } from "@/features/landing/Footer";
import { Hero } from "@/features/landing/Hero";
import { MobileCta } from "@/features/landing/MobileCta";
import { Pricing } from "@/features/landing/Pricing";
import { Product } from "@/features/landing/Product";
import { ScrollDebug } from "@/features/landing/ScrollDebug";
import { Story } from "@/features/landing/Story";
import { brand } from "@/lib/brand";

const description =
  "Software para talleres mecánicos en Costa Rica: ingreso con fotos, pizarra de órdenes, cotización con IVA aprobada desde WhatsApp y recordatorios para que el cliente vuelva.";

export const metadata: Metadata = {
  title: `${brand.name} · ${brand.tagline}`,
  description,
  openGraph: {
    title: brand.name,
    description: brand.tagline,
    locale: "es_CR",
    type: "website",
  },
};

export default function Page() {
  return (
    <main>
      <Hero />
      <Story />
      <Product />
      <CostaRica />
      <Pricing />
      <Demo />
      <Footer />
      <MobileCta />
      <ScrollDebug />
    </main>
  );
}
