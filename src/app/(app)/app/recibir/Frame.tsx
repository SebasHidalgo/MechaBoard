import { Check } from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";
import { PageHeader } from "@/components/ui/page-header";
import { phoneShown, plateShown } from "@/lib/customer-display";
import { FUEL_LEVELS, kmShown, STEPS, stepHref } from "@/lib/reception";
import { cn } from "@/lib/utils";
import type { Draft } from "@/server/modules/receptions/receptions";
import { DiscardDraft } from "./DiscardDraft";
import { PresenceLine } from "./ReceptionLive";
import { ownerName } from "./parts";

/** A step's line in the summary that fills itself (R8): what it holds so far, or nothing yet. */
export function summaryOf(d: Draft, n: number): string {
  const saved = n <= d.step;
  if (n === 1)
    return `${plateShown(d.vehicle.plate, d.vehicle.noPlate)}, ${d.vehicle.line}`;
  if (n === 2) {
    const by = d.broughtByName
      ? ` · Lo trae ${d.broughtByName}${d.broughtByPhone ? `, ${phoneShown(d.broughtByPhone)}` : ""}`
      : "";
    return `${ownerName(d.owner)}${by}`;
  }
  if (n === 3) return d.reported ?? (saved ? "Nada anotado" : "");
  const fuel = FUEL_LEVELS.find((f) => f.value === d.fuel);
  const read = [
    d.odometerKm !== null && kmShown(d.odometerKm),
    fuel && `Combustible: ${fuel.label}`,
  ].filter(Boolean);
  return read.length ? read.join(" · ") : saved ? "Nada anotado" : "";
}

// A step's page, or the summary's (`current` past the last step): its head, the steps beside it on a computer, a bar on a phone.
export function Frame({
  draft,
  current,
  title,
  lead,
  shopId,
  children,
}: {
  draft: Draft;
  current: number;
  title: string;
  lead: string;
  shopId: string;
  children: React.ReactNode;
}) {
  const last = STEPS.length;
  return (
    // The page's end clears the fixed «Atrás» and «Seguir»: under md the shell's own room does.
    <div className="grid gap-6 md:gap-8 md:pb-12 lg:pb-0">
      <PageHeader
        back={{ href: "/app/recibir", label: "Recibir" }}
        title={title}
        lead={lead}
        aside={
          current <= last && (
            <div className="grid w-full gap-2 md:w-56 lg:hidden">
              <p className="numeric text-app-label font-bold">
                Paso {current} de {last}
              </p>
              <div aria-hidden="true" className="flex gap-1.5">
                {STEPS.map((s) => (
                  <span
                    key={s.n}
                    className={cn(
                      "h-1.5 flex-1 rounded-pill",
                      s.n === current
                        ? "bg-accent"
                        : s.n < current
                          ? "bg-surface-inverse"
                          : "bg-border-subtle",
                    )}
                  />
                ))}
              </div>
            </div>
          )
        }
      />
      <PresenceLine />
      <div className="grid items-start gap-6 lg:grid-cols-[18.5rem_minmax(0,1fr)] lg:gap-10">
        <nav
          aria-label="Pasos"
          className="hidden lg:sticky lg:top-6 lg:row-span-2 lg:block"
        >
          <ol className="grid gap-1">
            {STEPS.map((s) => {
              // A step seen can be opened again (R8); the next one only by «Seguir».
              const open = s.n <= draft.step + 1 && s.n !== current;
              const done = s.n <= draft.step;
              const line = summaryOf(draft, s.n);
              const inner = (
                <>
                  <span
                    aria-hidden="true"
                    className={cn(
                      "grid size-8 shrink-0 place-items-center rounded-pill border-2 numeric text-app-label font-bold",
                      s.n === current
                        ? "border-border-strong bg-accent text-accent-ink"
                        : done
                          ? "border-surface-inverse bg-surface-inverse text-ink-inverse"
                          : "border-border-subtle bg-surface-raised text-ink-muted",
                    )}
                  >
                    {done && s.n !== current ? (
                      <Check weight="bold" className="size-4" />
                    ) : (
                      s.n
                    )}
                  </span>
                  <span className="grid min-w-0 gap-0.5">
                    <span className="font-bold">{s.title}</span>
                    {line && (
                      <span className="line-clamp-2 text-app-meta break-words text-ink-muted">
                        {line}
                      </span>
                    )}
                  </span>
                </>
              );
              const row =
                "flex min-h-tap items-start gap-3 rounded-control px-3 py-2.5";
              return (
                <li key={s.n}>
                  {open ? (
                    <Link
                      href={stepHref(draft.id, s.n)}
                      className={cn(
                        row,
                        "hover:bg-surface-sunken focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus",
                      )}
                    >
                      {inner}
                    </Link>
                  ) : (
                    <div
                      aria-current={s.n === current ? "step" : undefined}
                      className={cn(row, s.n === current && "bg-surface-paper")}
                    >
                      {inner}
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
        </nav>
        <div className="grid min-w-0 gap-6 lg:rounded-panel lg:border-2 lg:border-border-strong lg:bg-surface-raised lg:p-7">
          {children}
        </div>
        <div className="lg:col-start-2">
          <DiscardDraft
            shopId={shopId}
            receptionId={draft.id}
            revision={draft.revision}
            plate={plateShown(draft.vehicle.plate, draft.vehicle.noPlate)}
          />
        </div>
      </div>
    </div>
  );
}
