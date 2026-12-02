import type { Metadata } from "next";
import { SessionGuard } from "@/components/session-guard";
import { appUrl } from "@/lib/app-url";
import { brand } from "@/lib/brand";
import { anybody, barlow } from "@/lib/fonts";
import "./globals.css";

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
        <SessionGuard />
      </body>
    </html>
  );
}
