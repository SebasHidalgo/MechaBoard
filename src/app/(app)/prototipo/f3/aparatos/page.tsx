import type { Metadata } from "next";
import { Devices } from "./Devices";

export const metadata: Metadata = { title: "Modo taller" };

export default function Page() {
  return <Devices />;
}
