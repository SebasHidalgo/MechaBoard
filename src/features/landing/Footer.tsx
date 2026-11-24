import { brand } from "@/lib/brand";

export function Footer() {
  return (
    <footer className="footer">
      <div className="wrap flex flex-col gap-8 md:flex-row md:items-end md:justify-between">
        <div>
          <p className="wordmark wordmark-lg">{brand.name}</p>
          <p className="mt-2 max-w-[34rem] text-[1.0625rem]">{brand.tagline}</p>
        </div>
        <nav aria-label="Pie de página" className="flex flex-wrap gap-x-2">
          <a href="#producto" className="navlink">
            Producto
          </a>
          <a href="#costa-rica" className="navlink">
            Costa Rica
          </a>
          <a href="#precios" className="navlink">
            Precios
          </a>
          <a href="#demo" className="navlink">
            Taller piloto
          </a>
        </nav>
      </div>
      <p className="wrap muted mt-10 text-sm">© 2026 {brand.name}</p>
    </footer>
  );
}
