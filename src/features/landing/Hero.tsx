"use client";

import { easeInOut, span } from "@/features/brake-story";
import { Button } from "@/components/ui/button";
import { brand } from "@/lib/brand";
import { order, shop } from "@/lib/sample";
import { PlateBadge } from "@/components/domain/plate-badge";
import { HeroLoop } from "./HeroLoop";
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
    <section ref={ref} className="hero" aria-labelledby="hero-title">
      <header className="top">
        <span className="wordmark">{brand.name}</span>
        <nav className="flex items-center gap-1" aria-label="Principal">
          <a href="#producto" className="navlink max-md:hidden">
            Producto
          </a>
          <a href="#precios" className="navlink max-md:hidden">
            Precios
          </a>
          {/* For shops already in: a plain link, it leaves the landing. */}
          <a href="/entrar" className="navlink">
            Entrar
          </a>
          <Button asChild variant="ink" size="sm">
            <a href="#demo">Quiero ser taller piloto</a>
          </Button>
        </nav>
      </header>

      <p className="kicker">Para talleres mecánicos, pequeños y grandes</p>
      <h1 id="hero-title" className="h1">
        <span className="h1-line" data-line="1">
          ¿Ya está
        </span>
        <span className="h1-line" data-line="2">
          mi carro?
        </span>
      </h1>

      <HeroLoop />

      <div className="hero-foot">
        <div className="max-w-[40rem]">
          <p className="lead">{brand.tagline}</p>
          <p className="mt-3 max-w-[36rem] text-[1.0625rem] leading-snug font-semibold">
            {brand.name} se está construyendo junto con talleres piloto.
          </p>
          <p className="mt-3 max-w-[36rem] text-[1.0625rem] leading-snug text-ink-muted">
            El taller mueve la orden en la pizarra y, con un toque desde su
            WhatsApp, el cliente recibe cada paso: fotos, cotización para
            aprobar, aviso de listo y recordatorio para volver.
          </p>
          {/* Phones get the sticky bar once past the hero; desktop acts here. */}
          <Button
            asChild
            variant="ink"
            size="lg"
            className="mt-6 max-md:hidden"
          >
            <a href="#demo">Quiero ser taller piloto</a>
          </Button>
        </div>
        <div className="hero-plate">
          <PlateBadge plate={order.plate} size="lg" />
          <p className="mt-2 text-[0.9375rem] font-semibold">
            {order.id} · {shop.name}
            <br />
            <span className="font-normal text-ink-muted">
              Baje y siga la orden de principio a fin.
            </span>
          </p>
        </div>
      </div>
      <div className="tape" aria-hidden="true" />
    </section>
  );
}
