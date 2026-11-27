import type { Metadata } from "next";
import { Anybody, Barlow } from "next/font/google";
import { appUrl } from "@/lib/app-url";
import { brand } from "@/lib/brand";
import "./globals.css";

// Metric-matched fallbacks keep CLS near zero; system stacks live in the tokens.
// Display: the wdth axis drives the kinetic type and the plate lettering.
const anybody = Anybody({
  subsets: ["latin"],
  axes: ["wdth"],
  variable: "--font-anybody",
  display: "swap",
  adjustFontFallback: true,
});

// Text: grotesk drawn from highway signs; reads well in sunlight.
const barlow = Barlow({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-barlow",
  display: "swap",
  adjustFontFallback: true,
});

export const metadata: Metadata = {
  metadataBase: new URL(appUrl()),
  title: brand.name,
  description: brand.tagline,
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // The brake story's GPU probe stamps data-gl on <html> before hydration.
    <html
      lang="es-CR"
      className={`${anybody.variable} ${barlow.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <body className="flex min-h-full flex-col bg-surface font-sans text-ink">
        {children}
      </body>
    </html>
  );
}
