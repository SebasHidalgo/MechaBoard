import type { Metadata } from "next";
import { CreateShop } from "./CreateShop";

export const metadata: Metadata = {
  title: "Crear su taller",
  robots: { index: false },
};

export default function Page() {
  return (
    <>
      <h1 className="font-display text-[2rem] leading-none font-black tracking-tight">
        Su taller
      </h1>
      <p className="mt-2 text-ink-muted">
        Tres datos y listo. Usted queda como dueño y luego puede sumar a su
        equipo.
      </p>
      <CreateShop />
    </>
  );
}
