import type { Compared } from "@/lib/form-changes";
import type { Other } from "@/lib/step-values";
import { cn } from "@/lib/utils";

// Two versions of a form, field by field: the saved one, then this person's (the dialog, and its page without scripts); what only the other person changed stays with either.
export function CompareList({
  other,
  rows,
  also = [],
}: {
  other: Other;
  rows: readonly Compared[];
  also?: readonly { label: string; value: string; plate?: true }[];
}) {
  return (
    <dl className="grid gap-3">
      {rows.map(({ label, theirs, mine, untouched, plate }) => (
        <div
          key={label}
          className="grid gap-2 rounded-control border-2 border-border-strong bg-surface-raised p-3.5"
        >
          <dt className="text-app-meta font-bold tracking-[0.12em] text-ink-muted uppercase">
            {label}
          </dt>
          <dd className="grid gap-2 sm:grid-cols-2 sm:gap-4">
            <div className="grid content-start gap-0.5">
              <span className="text-app-label text-ink-muted">
                {untouched ? "Como estaba" : `Lo de ${other.of}`}
              </span>
              <span
                className={cn("whitespace-pre-line", plate && "plate-text")}
              >
                {theirs}
              </span>
            </div>
            <div className="grid content-start gap-0.5 border-t-2 border-border-subtle pt-2 sm:border-t-0 sm:border-l-2 sm:pt-0 sm:pl-4">
              <span className="text-app-label text-ink-muted">Lo suyo</span>
              <span
                className={cn(
                  "font-bold whitespace-pre-line",
                  plate && "plate-text",
                )}
              >
                {mine}
              </span>
            </div>
          </dd>
        </div>
      ))}
      {also.map(({ label, value, plate }) => (
        <div
          key={label}
          className="grid gap-0.5 rounded-control border-2 border-border-subtle bg-surface-sunken p-3.5"
        >
          <dt className="text-app-meta font-bold tracking-[0.12em] text-ink-muted uppercase">
            {label}
          </dt>
          <dd className="grid gap-0.5">
            <span className={cn("whitespace-pre-line", plate && "plate-text")}>
              {value}
            </span>
            <span className="text-app-label text-ink-muted">
              Lo cambió {other.of}. Queda así.
            </span>
          </dd>
        </div>
      ))}
    </dl>
  );
}
