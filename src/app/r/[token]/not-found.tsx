import type { Metadata } from "next";
import { Unavailable } from "./parts";

export const metadata: Metadata = {
  title: { absolute: "Comprobante" },
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function NotFound() {
  return <Unavailable />;
}
