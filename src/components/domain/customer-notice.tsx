import { Region, RegionTitle } from "@/components/ui/region";
import { brand } from "@/lib/brand";
import { customerNotice, NOTICE } from "@/lib/customer-notice";
import { phoneShown } from "@/lib/customer-display";

/** The shop's privacy notice to its customers (R14, F2-K): the same on the link's page and in the app. */
export function CustomerNotice({
  shop,
}: {
  shop: { name: string; phone: string };
}) {
  return (
    <div className="grid grid-cols-1 gap-5">
      <div className="divide-y-2 divide-border-subtle rounded-panel border-2 border-border-strong bg-surface-raised">
        {customerNotice({
          name: shop.name,
          phone: phoneShown(shop.phone),
        }).map((part) => (
          <Region
            key={part.title}
            className="grid grid-cols-1 gap-x-8 gap-y-2 p-5 sm:grid-cols-[12rem_minmax(0,1fr)] sm:p-6"
          >
            <RegionTitle className="font-display text-app-heading font-extrabold text-balance">
              {part.title}
            </RegionTitle>
            <div className="grid max-w-[62ch] grid-cols-1 content-start gap-3 numeric">
              {part.lines.map((line) => (
                <p key={line} className="text-pretty wrap-break-word">
                  {line}
                </p>
              ))}
            </div>
          </Region>
        ))}
      </div>
      <p className="text-app-label text-ink-muted">
        <span className="numeric">
          Versión {NOTICE.version} · {NOTICE.date}.
        </span>{" "}
        {/* No referrer: the link's address never leaves its own pages (R10). */}
        <a
          href="/privacidad#clientes-de-los-talleres"
          rel="noreferrer"
          className="font-semibold text-ink underline underline-offset-4 focus-visible:outline-3 focus-visible:outline-focus"
        >
          Más sobre cómo {brand.name} guarda estos datos
        </a>
      </p>
    </div>
  );
}
