import type { Metadata } from "next";
import { SessionGuard } from "@/components/session-guard";
import { appUrl } from "@/lib/app-url";
import { brand } from "@/lib/brand";
import { atkinson, atkinsonMono, bigShoulders } from "@/lib/fonts";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(appUrl()),
  title: brand.name,
  description: brand.tagline,
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="es-CR"
      className={`${bigShoulders.variable} ${atkinson.variable} ${atkinsonMono.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col bg-surface font-sans text-ink">
        {children}
        <SessionGuard />
      </body>
    </html>
  );
}
