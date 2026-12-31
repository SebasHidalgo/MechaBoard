import type { Metadata } from "next";
import { Mine } from "./Mine";

export const metadata: Metadata = { title: "Sus órdenes" };

export default function Page() {
  return <Mine />;
}
