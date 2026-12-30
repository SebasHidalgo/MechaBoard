import localFont from "next/font/local";

// Self-hosted, so Next derives each metric-matched fallback from the file itself (Google's metrics list lacks all three): docs/design-system.md, "Type".

// Display: tall poster face; its opsz axis gives the Display cut at large sizes. Next sizes a fallback for the file's thinnest weight: globals.css has one for titles.
export const bigShoulders = localFont({
  src: "./fonts/big-shoulders.woff2",
  weight: "100 900",
  variable: "--font-big-shoulders",
  display: "swap",
  adjustFontFallback: false,
  fallback: ["Title Fallback"],
});

// Text: letters that never read as each other, in sunlight and in a hurry; its zero is ours, plain (tools/brand/plain-zero.py).
export const atkinson = localFont({
  src: "./fonts/atkinson-next.woff2",
  weight: "200 800",
  variable: "--font-atkinson",
  display: "swap",
  adjustFontFallback: "Arial",
});

// Plates and codes: even figures, a slashed zero that never reads as O.
export const atkinsonMono = localFont({
  src: "./fonts/atkinson-mono.woff2",
  weight: "200 800",
  variable: "--font-atkinson-mono",
  display: "swap",
  preload: false,
  adjustFontFallback: "Arial",
});
