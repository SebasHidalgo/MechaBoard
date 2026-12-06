import type { Metadata, Viewport } from "next";
import { RouteAnnouncer } from "@/components/route-announcer";
import { SessionGuard } from "@/components/session-guard";
import { appUrl } from "@/lib/app-url";
import { brand } from "@/lib/brand";
import { atkinson, atkinsonMono, bigShoulders } from "@/lib/fonts";
import { color } from "@/lib/tokens";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(appUrl()),
  title: brand.name,
  description: brand.tagline,
};

// The browser's bar matches the app's paper top bar; the landing's layout sets its vermilion.
export const viewport: Viewport = { themeColor: color.surfacePaper };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="es-CR"
      className={`${bigShoulders.variable} ${atkinson.variable} ${atkinsonMono.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col bg-surface font-sans text-ink">
        {children}
        <SessionGuard />
        <RouteAnnouncer />
      </body>
    </html>
  );
}
