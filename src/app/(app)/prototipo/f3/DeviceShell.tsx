"use client";

import { DeviceTablet, SignOut } from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { BASE, clock, DEVICE, NOW, person, SHOP } from "./data";
import { ProtoBar } from "./ProtoBar";
import { leave, useDemo } from "./store";

const IDLE = 180;
const WARN = 20;

// The shop's device: an ink bar no account ever wears, and who is inside with the PIN, for three minutes without a touch (R18, R20).
export function DeviceShell({
  ids,
  inside = false,
  children,
}: {
  ids: number[];
  // This page needs someone inside with their PIN.
  inside?: boolean;
  children: React.ReactNode;
}) {
  const who = person(useDemo().inside);
  return (
    <div className="flex min-h-svh flex-col">
      <ProtoBar ids={ids} />
      <header className="top-bar surface-inverse sticky top-0 z-sticky">
        <div className="mx-auto flex h-16 max-w-[90rem] items-center gap-3 px-4 sm:px-6 lg:px-8">
          <DeviceTablet
            aria-hidden="true"
            weight="bold"
            className="size-6 shrink-0"
          />
          <span className="grid min-w-0 leading-tight">
            <span className="truncate text-app-field font-bold">{SHOP}</span>
            <span className="truncate text-app-meta font-semibold text-ink-inverse-muted">
              {DEVICE}
            </span>
          </span>
          <span className="ml-auto font-display numeric text-app-title font-extrabold">
            {clock(NOW)}
          </span>
        </div>
      </header>
      {who && inside && <Inside key={who.id} name={who.name} />}
      <main className="mx-auto w-full max-w-[90rem] min-w-0 flex-1 px-4 pt-5 pb-14 sm:px-6 md:pt-8 lg:px-8">
        {inside && !who ? (
          <div className="grid justify-items-start gap-5">
            <h1 className="font-display text-app-hero font-extrabold">
              Entre con su PIN
            </h1>
            <p className="max-w-[60ch] text-ink-muted">
              Esta página es de un mecánico. Escoja su nombre para seguir.
            </p>
            <Link
              href={`${BASE}/taller/entrar`}
              className={buttonVariants({ size: "lg" })}
            >
              Escoger mi nombre
            </Link>
          </div>
        ) : (
          children
        )}
      </main>
    </div>
  );
}

function Inside({ name }: { name: string }) {
  const router = useRouter();
  const touched = useRef(0);
  const [left, setLeft] = useState(IDLE);
  useEffect(() => {
    touched.current = Date.now();
    const touch = () => {
      touched.current = Date.now();
      setLeft(IDLE);
    };
    const tick = setInterval(() => {
      const now = IDLE - Math.floor((Date.now() - touched.current) / 1000);
      setLeft(now);
      if (now > 0) return;
      leave();
      router.push(`${BASE}/taller`);
    }, 1000);
    for (const e of ["pointerdown", "keydown", "scroll"])
      window.addEventListener(e, touch, { passive: true });
    return () => {
      clearInterval(tick);
      for (const e of ["pointerdown", "keydown", "scroll"])
        window.removeEventListener(e, touch);
    };
  }, [router]);
  return (
    <div className="border-b-2 border-border-strong bg-surface-paper">
      <div className="mx-auto flex max-w-[90rem] items-center gap-3 px-4 py-2 sm:px-6 lg:px-8">
        <span
          aria-hidden="true"
          className="grid size-11 shrink-0 place-items-center rounded-pill border-2 border-border-strong bg-accent font-display text-app-heading font-extrabold text-accent-ink"
        >
          {name[0]}
        </span>
        <span className="grid min-w-0 leading-tight">
          <span className="truncate text-app-field font-bold">{name}</span>
          <span role="status" className="text-app-label text-ink-muted">
            {left <= WARN
              ? `Se cierra en ${left} s. Toque para seguir.`
              : "Se cierra sola a los 3 minutos."}
          </span>
        </span>
        <Button
          variant="outline"
          className="ml-auto"
          onClick={() => {
            leave();
            router.push(`${BASE}/taller`);
          }}
        >
          <SignOut aria-hidden="true" weight="bold" />
          Salir
        </Button>
      </div>
    </div>
  );
}
