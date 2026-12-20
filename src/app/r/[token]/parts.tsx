import { HourglassHigh, LinkBreak } from "@phosphor-icons/react/dist/ssr";
import { brand } from "@/lib/brand";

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
    <section aria-labelledby={id} className="grid gap-3 px-1">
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
