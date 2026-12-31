import type { Metadata } from "next";
import { DeviceBoard } from "./DeviceBoard";

export const metadata: Metadata = { title: "Modo taller" };

export default function Page() {
  return <DeviceBoard />;
}
