import { Anybody, Barlow } from "next/font/google";
import { GlProbe } from "@/features/brake-story/GlProbe";
import "@/features/landing/landing.css";

// Display: width axis 50–150 drives the kinetic type and the plate lettering.
const anybody = Anybody({
  subsets: ["latin"],
  axes: ["wdth"],
  variable: "--c-display",
});

// Text: grotesk drawn from highway signs and plates; reads well in sunlight.
const barlow = Barlow({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--c-font",
});

const vars = {
  "--white": "#FFFFFF",
  "--paper": "#F5F4EF",
  "--floor": "#E7E5DC",
  "--ink": "#0D0D0B",
  "--ink2": "#46453F",
  "--line": "#C9C6B9",
  "--yellow": "#FFD000",
  "--red": "#C4122F",
  "--green": "#0B7A3A",
  "--chat": "#EAE6DD",
  "--out": "#D9F2CC",
  "--heat": "#FF4A12",
} as React.CSSProperties;

export default function MarketingLayout({ children }: LayoutProps<"/">) {
  return (
    <div
      className={`${anybody.variable} ${barlow.variable} lc min-h-svh bg-(--paper) [font-family:var(--c-font)] text-(--ink) antialiased selection:bg-(--yellow)`}
      style={vars}
    >
      <GlProbe />
      {children}
    </div>
  );
}
