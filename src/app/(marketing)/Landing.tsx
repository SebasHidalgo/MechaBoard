import type { Metadata } from "next";
import { KeptForm } from "@/components/kept-form";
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
import type { FieldErrors } from "@/lib/pilot";

const description =
  "Software para talleres mecánicos en Costa Rica: ingreso con fotos, pizarra de órdenes, cotización con IVA aprobada desde WhatsApp y avisos al cliente con un toque.";

export const metadata: Metadata = {
  description,
  alternates: { canonical: "/" },
  openGraph: {
    title: brand.name,
    description: brand.tagline,
    locale: "es_CR",
    type: "website",
  },
};

// The landing, its pilot form's answers given by the page: streamed into `/`, drawn with the page after a send (F2-J2).
export function Landing({
  formToken,
  sentBefore,
  errorsBefore,
  refused,
}: {
  formToken: React.ReactNode;
  sentBefore: React.ReactNode;
  errorsBefore: Partial<Record<keyof FieldErrors, React.ReactNode>>;
  refused: React.ReactNode;
}) {
  return (
    <main>
      {/* It runs before the hero paints. */}
      <script dangerouslySetInnerHTML={{ __html: loaderScript() }} />
      <Hero board={<HeroBoard />} />
      <Story />
      <ShopSees />
      <CostaRica />
      <Pricing />
      {/* Static, so links land on it and typing is never replaced; the token streams in. */}
      <div id="demo">
        <KeptForm owner="nadie">
          <Demo
            formToken={formToken}
            sentBefore={sentBefore}
            errorsBefore={errorsBefore}
          />
        </KeptForm>
      </div>
      {refused}
      <Footer />
      <MobileCta />
      {/* Last, so it runs once every section above has hydrated. */}
      <Reveal />
    </main>
  );
}
