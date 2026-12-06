import type { MetadataRoute } from "next";
import { brand } from "@/lib/brand";
import { color } from "@/lib/tokens";

// What a phone shows when the site is added to its home screen; icons drawn by tools/brand/images.mjs.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: brand.name,
    short_name: brand.name,
    description: brand.tagline,
    lang: "es-CR",
    start_url: "/",
    display: "browser",
    background_color: color.surface,
    theme_color: color.accent,
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      {
        src: "/icons/maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
