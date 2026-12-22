import { Phone, Prohibit, WhatsappLogo } from "@phosphor-icons/react/dist/ssr";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import {
  phoneShown,
  receptionVoided,
  whatsappLink,
} from "@/lib/customer-display";
import { cn } from "@/lib/utils";
import { RegionTitle } from "@/components/ui/region";

// What the customer's and the vehicle's pages share: a section's heading, a data row, a phone with its actions, a voided reception's tag.

export function Heading({
  count,
  children,
}: {
  count?: number;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <RegionTitle className="font-display text-app-title font-extrabold">
        {children}
      </RegionTitle>
      {count !== undefined && (
        <p className="numeric text-app-label text-ink-muted">{count}</p>
      )}
    </div>
  );
}

/** A fact row's box and its term: every card of facts, «Lo anotado» too, reads the same (F2-H3). */
export const rowClass = "grid content-start gap-1 px-5 py-4";
export const termClass = "text-app-label text-ink-muted";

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
    <div className={cn(rowClass, className)}>
      <dt className={termClass}>{term}</dt>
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

// A reception voided since keeps its history line, linked, marked «Anulada» (F2-H3).
export function VoidedTag({
  event,
}: {
  event: { action: string; reception?: { status: string } | null };
}) {
  return receptionVoided(event) ? (
    <>
      {" "}
      <Badge
        tone="error"
        size="sm"
        tail={false}
        icon={Prohibit}
        className="align-middle"
      >
        Anulada
      </Badge>
    </>
  ) : null;
}
