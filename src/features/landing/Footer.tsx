import { Envelope, WhatsappLogo } from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";
import { Wordmark } from "@/components/ui/wordmark";
import { brand, waLink } from "@/lib/brand";

export function Footer() {
  return (
    <footer className="footer">
      <div className="wrap footer-grid">
        <div>
          <Wordmark className="text-[clamp(2.5rem,7vw,4.5rem)]" />
          <p className="footer-tag">{brand.tagline}</p>
        </div>
        <nav aria-label="Pie de página" className="footer-nav">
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
      <div className="wrap footer-meta">
        <p>© 2026 {brand.name}</p>
        <a href={`mailto:${brand.email}`} className="navlink">
          <Envelope weight="bold" aria-hidden="true" />
          {brand.email}
        </a>
        <a href={waLink} className="navlink" rel="noopener noreferrer">
          <WhatsappLogo weight="bold" aria-hidden="true" />
          WhatsApp {brand.whatsapp.display}
        </a>
        <a href="/privacidad" className="navlink">
          Aviso de privacidad
        </a>
      </div>
    </footer>
  );
}
