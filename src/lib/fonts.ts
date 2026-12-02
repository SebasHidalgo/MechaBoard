import { Anybody, Barlow } from "next/font/google";

// One instance of each font: the root layout and global-error both use these.

// Display: wdth drives the kinetic type and plate lettering; fallback stacks live in the tokens.
export const anybody = Anybody({
  subsets: ["latin"],
  axes: ["wdth"],
  variable: "--font-anybody",
  display: "swap",
  adjustFontFallback: true,
});

// Text: grotesk drawn from highway signs; reads well in sunlight.
export const barlow = Barlow({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-barlow",
  display: "swap",
  adjustFontFallback: true,
});
