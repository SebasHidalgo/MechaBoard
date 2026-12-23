import { BackLink } from "./back-link";
import { cn } from "@/lib/utils";

// Every app page's head: the way back, the title and one line on the left, its own facts or action on the right.
export function PageHeader({
  back,
  title,
  lead,
  aside,
  className,
}: {
  back?: { href: string; label: string };
  title: React.ReactNode;
  lead?: React.ReactNode;
  aside?: React.ReactNode;
  className?: string;
}) {
  return (
    <header
      className={cn(
        "grid gap-x-8 gap-y-4 border-b-2 border-border-strong pb-5 md:grid-cols-[minmax(0,1fr)_auto] md:items-end md:pb-6",
        className,
      )}
    >
      <div className="min-w-0">
        {back && <BackLink href={back.href}>{back.label}</BackLink>}
        <h1
          className={cn(
            "font-display text-app-hero font-extrabold text-balance break-words",
            back && "mt-1",
          )}
        >
          {title}
        </h1>
        {lead && (
          <p className="mt-2 max-w-[62ch] break-words text-ink-muted">{lead}</p>
        )}
      </div>
      {aside && (
        <div className="flex flex-wrap items-center gap-3 md:justify-end">
          {aside}
        </div>
      )}
    </header>
  );
}
