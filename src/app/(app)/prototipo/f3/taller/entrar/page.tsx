import type { Metadata } from "next";
import { Names } from "./Names";

export const metadata: Metadata = { title: "¿Quién es usted?" };

export default function Page() {
  return <Names />;
}
