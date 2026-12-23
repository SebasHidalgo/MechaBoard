import {
  HourglassHigh,
  LinkBreak,
  Phone,
  ShieldCheck,
  WhatsappLogo,
} from "@phosphor-icons/react/dist/ssr";
import { Button } from "@/components/ui/button";
import { brand } from "@/lib/brand";
import { phoneShown, whatsappLink } from "@/lib/customer-display";
import { cn } from "@/lib/utils";

/** The shop, atop every page of the link, before the code too (F2-J4). */
export function ShopHeader({
  name,
  phone,
  narrow = false,
  children,
}: {
  name: string;
  phone: string;
  // As wide as the page under it: the code's card is narrower than the receipt.
  narrow?: boolean;
  children?: React.ReactNode;
}) {
  return (
    <header className="surface-inverse">
      <div
        className={cn(
          "mx-auto flex flex-wrap items-end justify-between gap-x-4 gap-y-3 px-5 pt-6 pb-7 sm:px-8 sm:pt-9",
          narrow ? "max-w-xl" : "max-w-2xl",
        )}
      >
        <div className="grid min-w-0 gap-1">
          <p className="font-display text-app-figure leading-none font-black wrap-anywhere">
            {name}
          </p>
          <p className="numeric text-ink-inverse-muted">
            Tel. {phoneShown(phone)}
          </p>
        </div>
        {children}
      </div>
    </header>
  );
}

/** The one way on when no code can go, or the link is locked: calling the shop, or writing to it. */
export function ShopContact({
  phone,
  whatsapp,
}: {
  phone: string;
  whatsapp: boolean;
}) {
  return (
    <div className="grid gap-2 sm:flex">
      <Button asChild size="lg">
        <a href={`tel:${phone}`}>
          <Phone aria-hidden="true" weight="bold" />
          {/* One flex item: the button's gap would double the space. */}
          <span>
            Llamar al <span className="numeric">{phoneShown(phone)}</span>
          </span>
        </a>
      </Button>
      {whatsapp && (
        <Button asChild variant="outline" size="lg">
          <a
            href={whatsappLink(phone)}
            target="_blank"
            rel="noopener noreferrer"
          >
            <WhatsappLogo aria-hidden="true" weight="bold" />
            Escribir al taller
          </a>
        </Button>
      )}
    </div>
  );
}

/** Who keeps the customer's data, and with what; the whole notice behind it (R14, F2-K). */
export function ShopFooter({
  shopName,
  token,
  children,
}: {
  shopName: string;
  token: string;
  children?: React.ReactNode;
}) {
  return (
    <footer className="grid gap-3 px-1 text-app-label text-ink-muted">
      <p className="flex items-start gap-2">
        <ShieldCheck
          aria-hidden="true"
          weight="bold"
          className="mt-0.5 size-5 shrink-0"
        />
        <span className="wrap-anywhere">
          Sus datos los guarda {shopName} para atender su vehículo, con{" "}
          {brand.name}. Para verlos, corregirlos o borrarlos, escríbale al
          taller.
        </span>
      </p>
      <p>
        <a
          href={`/r/${token}/aviso`}
          className="inline-flex min-h-tap items-center font-bold text-ink underline underline-offset-4 focus-visible:outline-3 focus-visible:outline-focus"
        >
          Aviso de privacidad
        </a>
      </p>
      {children}
      <p className="text-app-meta">Enviado con {brand.name}.</p>
    </footer>
  );
}

/** One part of the customer's receipt, under its title. */
export function Block({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section aria-labelledby={id} className="grid gap-3">
      <h2 id={id} className="font-display text-app-title font-extrabold">
        {title}
      </h2>
      {children}
    </section>
  );
}

/** The one answer for a link that opens nothing, and for one tried too often: what to do, never why. */
function Closed({
  icon: Icon,
  title,
  children,
}: {
  icon: typeof LinkBreak;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <main className="surface-app grid min-h-svh place-items-center bg-surface px-5 py-14">
      <div className="grid max-w-md justify-items-start gap-4 rounded-panel border-2 border-border-strong bg-surface-raised p-6 sm:p-8">
        <span
          aria-hidden="true"
          className="grid size-12 place-items-center rounded-pill border-2 border-border-strong bg-surface-paper"
        >
          <Icon weight="bold" className="size-6" />
        </span>
        <h1 className="font-display text-app-hero font-extrabold">{title}</h1>
        <div className="grid gap-2 text-ink-muted">{children}</div>
        <p className="text-app-meta text-ink-muted">{brand.name}</p>
      </div>
    </main>
  );
}

/** A wrong, ended, revoked or erased customer's link: the same words for all (R10, F2-J). */
export function Unavailable() {
  return (
    <Closed icon={LinkBreak} title="Este enlace no está disponible">
      <p>Puede que haya vencido o que el taller lo haya cambiado por otro.</p>
      <p>Pídale al taller un enlace nuevo.</p>
    </Closed>
  );
}

/** Too many links tried from this connection within the hour: every link gets this, the right one too. */
export function Limited() {
  return (
    <Closed icon={HourglassHigh} title="Demasiados intentos">
      <p>
        Desde esta conexión se probaron muchos enlaces en poco tiempo. Espere
        una hora y vuelva a abrir el suyo.
      </p>
    </Closed>
  );
}
