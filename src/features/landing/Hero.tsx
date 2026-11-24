"use client";

import { easeInOut, span } from "@/features/brake-story";
import { brand } from "@/lib/brand";
import { order, shop } from "@/lib/sample";
import { Plate } from "./Plate";
import { useScrub } from "./useScrub";

export function Hero() {
  // The question compresses as the visitor scrolls into the answer.
  const ref = useScrub<HTMLElement>(
    (el, p) => {
      el.style.setProperty("--h", p.toFixed(4));
      el.style.setProperty("--h1", easeInOut(span(p, 0, 0.7)).toFixed(4));
      el.style.setProperty("--h2", easeInOut(span(p, 0.12, 0.82)).toFixed(4));
    },
    { start: "top top", end: "bottom top", rest: 0 },
  );

  return (
    <section ref={ref} className="lc-hero" aria-labelledby="lc-hero-title">
      <header className="lc-top">
        <span className="lc-wordmark">{brand.name}</span>
        <nav className="flex items-center gap-1" aria-label="Principal">
          <a href="#producto" className="lc-navlink max-md:hidden">
            Producto
          </a>
          <a href="#precios" className="lc-navlink max-md:hidden">
            Precios
          </a>
          <a href="#demo" className="lc-btn lc-btn-sm">
            Quiero ser taller piloto
          </a>
        </nav>
      </header>

      <p className="lc-kicker">Para talleres de 1 a 10 mecánicos</p>
      <h1 id="lc-hero-title" className="lc-h1">
        <span className="lc-h1-line" data-line="1">
          ¿Ya está
        </span>
        <span className="lc-h1-line" data-line="2">
          mi carro?
        </span>
      </h1>

      <div className="lc-hero-foot">
        <div className="max-w-[40rem]">
          <p className="lc-lead">{brand.tagline}</p>
          <p className="mt-3 max-w-[36rem] text-[1.0625rem] leading-snug font-semibold">
            {brand.name} se está construyendo junto con talleres piloto.
          </p>
          <p className="mt-3 max-w-[36rem] text-[1.0625rem] leading-snug text-ink-muted">
            El taller mueve la orden en la pizarra y, con un toque desde su
            WhatsApp, el cliente recibe cada paso: fotos, cotización para
            aprobar, aviso de listo y recordatorio para volver.
          </p>
        </div>
        <div className="lc-hero-plate">
          <Plate size="lg">{order.plate}</Plate>
          <p className="mt-2 text-[0.9375rem] font-semibold">
            {order.id} · {shop.name}
            <br />
            <span className="font-normal text-ink-muted pointer-coarse:hidden">
              Baje y siga la orden de principio a fin.
            </span>
            <span className="font-normal text-ink-muted pointer-fine:hidden">
              Deslice hacia arriba: el freno se desarma con la orden.
            </span>
          </p>
        </div>
      </div>
      {/* Phones: the brake peeks over the edge, the story's first frame waiting below. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/models/brake/poster.webp"
        alt=""
        width={1400}
        height={1400}
        decoding="async"
        className="lc-hero-peek"
      />
      <div className="lc-tape" aria-hidden="true" />
    </section>
  );
}
