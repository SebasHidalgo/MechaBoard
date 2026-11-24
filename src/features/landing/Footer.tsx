import Link from "next/link";
import { brand, waLink } from "@/lib/brand";

export function Footer() {
  return (
    <footer className="footer">
      <div className="wrap flex flex-col gap-8 md:flex-row md:items-end md:justify-between">
        <div>
          <p className="wordmark wordmark-lg">{brand.name}</p>
          <p className="mt-2 max-w-[34rem] text-[1.0625rem]">{brand.tagline}</p>
        </div>
        <nav aria-label="Pie de página" className="flex flex-wrap gap-x-2">
          <Link href="/#producto" className="navlink">
            Producto
          </Link>
          <Link href="/#costa-rica" className="navlink">
            Costa Rica
          </Link>
          <Link href="/#precios" className="navlink">
            Precios
          </Link>
          <Link href="/#demo" className="navlink">
            Taller piloto
          </Link>
        </nav>
      </div>
      <div className="wrap mt-10 flex flex-col gap-x-2 sm:flex-row sm:flex-wrap sm:items-center">
        <p className="muted text-sm sm:mr-4">© 2026 {brand.name}</p>
        <a href={`mailto:${brand.email}`} className="navlink -ml-3 text-sm">
          {brand.email}
        </a>
        <a
          href={waLink}
          className="navlink -ml-3 text-sm sm:ml-0"
          rel="noopener noreferrer"
        >
          WhatsApp {brand.whatsapp.display}
        </a>
        <a href="/privacidad" className="navlink -ml-3 text-sm sm:ml-0">
          Aviso de privacidad
        </a>
      </div>
    </footer>
  );
}
