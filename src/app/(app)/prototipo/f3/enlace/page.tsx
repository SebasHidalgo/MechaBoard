import type { Metadata } from "next";
import { CustomerLink } from "./CustomerLink";

export const metadata: Metadata = { title: "El enlace del cliente" };

export default function Page() {
  return <CustomerLink />;
}
