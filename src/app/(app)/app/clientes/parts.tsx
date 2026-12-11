import { Phone, WhatsappLogo } from "@phosphor-icons/react/dist/ssr";
import { buttonVariants } from "@/components/ui/button";
import { phoneShown, whatsappLink } from "@/lib/customer-display";
import { cn } from "@/lib/utils";

// What the customer's and the vehicle's pages share: a section's heading, a data row, a phone with its actions.

export function Heading({
  id,
  count,
  children,
}: {
  id: string;
  count?: number;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <h2 id={id} className="font-display text-app-title font-extrabold">
        {children}
      </h2>
      {count !== undefined && (
        <p className="numeric text-app-label text-ink-muted">{count}</p>
      )}
    </div>
  );
}

export function Row({
  term,
  className,
  children,
}: {
  term: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={cn("grid content-start gap-1 px-5 py-4", className)}>
      <dt className="text-app-label text-ink-muted">{term}</dt>
      <dd className="grid justify-items-start gap-0.5">{children}</dd>
    </div>
  );
}

export const None = ({ children }: { children: React.ReactNode }) => (
  <span className="text-ink-muted">{children}</span>
);

/** The number, «Llamar», and «WhatsApp» when it is offered. */
export function PhoneActions({
  phone,
  whatsapp,
}: {
  phone: string;
  whatsapp: boolean;
}) {
  return (
    <>
      <span className="numeric font-semibold">{phoneShown(phone)}</span>
      <span className="mt-2 flex flex-wrap gap-2">
        <a
          href={`tel:${phone}`}
          className={buttonVariants({ variant: "outline", size: "sm" })}
        >
          <Phone aria-hidden="true" weight="bold" />
          Llamar
        </a>
        {whatsapp && (
          <a
            href={whatsappLink(phone)}
            target="_blank"
            rel="noopener noreferrer"
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            <WhatsappLogo aria-hidden="true" weight="bold" />
            WhatsApp
          </a>
        )}
      </span>
    </>
  );
}
