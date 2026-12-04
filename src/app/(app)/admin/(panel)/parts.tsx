import { cn } from "@/lib/utils";

// What Administración's pages share: the head, a list, a status chip and the dates.

const zone = { timeZone: "America/Costa_Rica" } as const;
const dayFmt = new Intl.DateTimeFormat("es-CR", {
  ...zone,
  day: "numeric",
  month: "short",
});
const dateFmt = new Intl.DateTimeFormat("es-CR", {
  ...zone,
  day: "numeric",
  month: "short",
  year: "numeric",
});
const stampFmt = new Intl.DateTimeFormat("es-CR", {
  ...zone,
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
});
export const day = (d: Date) => dayFmt.format(d);
export const date = (d: Date) => dateFmt.format(d);
export const stamp = (d: Date) => stampFmt.format(d);

export function PageHead({
  title,
  lead,
  action,
}: {
  title: string;
  lead?: string;
  action?: React.ReactNode;
}) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div className="min-w-0">
        <h1 className="font-display text-app-hero font-black text-balance font-stretch-88%">
          {title}
        </h1>
        {lead && <p className="mt-2 max-w-prose text-ink-muted">{lead}</p>}
      </div>
      {action}
    </header>
  );
}

export const listClass =
  "divide-y-2 divide-border-subtle rounded-panel border-3 border-border-strong bg-surface-raised";

const CHIP = {
  success: "border-success bg-success text-success-ink",
  danger: "border-danger bg-danger text-danger-ink",
  plain: "border-border-strong bg-surface-raised text-ink",
};

export function Chip({
  tone,
  children,
}: {
  tone: keyof typeof CHIP;
  children: React.ReactNode;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-chip border-2 px-2 py-0.5 text-app-meta font-bold whitespace-nowrap",
        CHIP[tone],
      )}
    >
      {children}
    </span>
  );
}
