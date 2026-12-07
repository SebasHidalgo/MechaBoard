import type { Viewport } from "next";
import { Toaster } from "@/components/ui/toast";
import { InPageLinks } from "@/features/landing/InPageLinks";
import { color } from "@/lib/tokens";
import "@/features/landing/landing.css";

// The landing and /privacidad open on vermilion.
export const viewport: Viewport = { themeColor: color.accent };

export default function MarketingLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="landing min-h-svh bg-surface font-sans text-ink antialiased">
      <InPageLinks />
      {children}
      <Toaster />
    </div>
  );
}
