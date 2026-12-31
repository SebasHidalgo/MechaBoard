"use client";

import { Password } from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { Board } from "../Board";
import { BASE } from "../data";
import { DeviceShell } from "../DeviceShell";
import { useDemo } from "../store";

// The device with nobody inside: the board to look at, and one way in (R21).
export function DeviceBoard() {
  const { orders } = useDemo();
  return (
    <DeviceShell ids={[18, 21, 20, 9]}>
      <div className="grid gap-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h1 className="font-display text-app-hero font-extrabold">
            La pizarra
          </h1>
          <Link
            href={`${BASE}/taller/entrar`}
            className={buttonVariants({
              size: "lg",
              className: "w-full sm:w-auto",
            })}
          >
            <Password aria-hidden="true" weight="bold" />
            Entrar con mi PIN
          </Link>
        </div>
        <Board
          orders={orders}
          me={null}
          mechanic={false}
          hrefOf={() => null}
          readOnly
        />
      </div>
    </DeviceShell>
  );
}
