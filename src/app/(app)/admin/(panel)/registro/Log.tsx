import { ListChecks } from "@phosphor-icons/react/dist/ssr";
import { Notice } from "@/components/ui/notice";
import { PageHeader } from "@/components/ui/page-header";
import { PageSize } from "@/components/ui/page-size";
import { Pagination } from "@/components/ui/pagination";
import { HISTORY_CAP, HISTORY_SIZES, type HistorySize } from "@/shared/history";
import { Empty, hour, longDay, Parts } from "../parts";

type Entry = { seq: number; createdAt: Date };
type LogPage<E extends Entry> = {
  entries: E[];
  page: number;
  pages: number;
  total: number;
  first: number;
  last: number;
  capped: boolean;
};

// One of Registro's two trails, day by day and a page at a time as Historial (F2-F).
export function Log<E extends Entry>({
  here,
  totals,
  lead,
  size,
  log,
  children,
}: {
  here: "/admin/registro" | "/admin/registro/catalogo";
  totals: { invitations: number; catalog: number };
  lead: string;
  size: HistorySize;
  log: LogPage<E>;
  // One line of it.
  children: (e: E) => React.ReactNode;
}) {
  const href = (n: number) =>
    `${here}?pagina=${n}${size === HISTORY_SIZES[0] ? "" : `&mostrar=${size}`}`;
  const days = Map.groupBy(log.entries, (e) => longDay(e.createdAt));
  return (
    <div className="grid gap-8 md:gap-10">
      <PageHeader
        title="Registro"
        lead={lead}
        aside={
          <Parts
            label="Registros"
            items={[
              {
                href: "/admin/registro",
                label: "Invitaciones",
                value: totals.invitations,
              },
              {
                href: "/admin/registro/catalogo",
                label: "Catálogo",
                value: totals.catalog,
              },
            ].map((p) => ({ ...p, current: p.href === here }))}
          />
        }
      />
      {log.total ? (
        <div className="grid gap-6">
          {/* Where the list is and how many per page, above it, as Historial's. */}
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 rounded-panel border-2 border-border-strong bg-surface-paper p-3 pl-4">
            <p className="self-center numeric font-semibold" aria-live="polite">
              Mostrando {log.first}–{log.last} de {log.total}
            </p>
            <div className="ml-auto">
              <PageSize size={size} sizes={HISTORY_SIZES} action={here} />
            </div>
          </div>
          {log.capped && (
            <Notice>
              «Todos» muestra las {HISTORY_CAP} anotaciones más recientes. Para
              ver las anteriores, elija 20 por página.
            </Notice>
          )}
          {[...days].map(([day, list]) => (
            <section key={day} className="grid gap-2.5">
              <div className="flex items-center gap-3">
                <h2 className="text-app-label font-bold text-ink-muted first-letter:uppercase">
                  {day}
                </h2>
                <span
                  aria-hidden="true"
                  className="h-0.5 flex-1 bg-border-subtle"
                />
              </div>
              <ol className="grid divide-y-2 divide-border-subtle overflow-hidden rounded-panel border-2 border-border-strong bg-surface-raised">
                {list.map((e) => (
                  <li
                    key={e.seq}
                    className="grid grid-cols-[4.75rem_minmax(0,1fr)] items-baseline gap-3 px-4 py-3 sm:px-5"
                  >
                    <time
                      dateTime={e.createdAt.toISOString()}
                      className="justify-self-start rounded-pill border-[1.5px] border-border-subtle bg-surface-paper px-2 py-0.5 numeric text-app-meta font-bold whitespace-nowrap text-ink-muted"
                    >
                      {hour(e.createdAt)}
                    </time>
                    <div className="min-w-0">{children(e)}</div>
                  </li>
                ))}
              </ol>
            </section>
          ))}
          <div className="flex justify-center empty:hidden">
            <Pagination
              label="Páginas del registro"
              page={log.page}
              pages={log.pages}
              href={href}
            />
          </div>
        </div>
      ) : (
        <Empty icon={ListChecks}>Todavía no hay nada en este registro.</Empty>
      )}
    </div>
  );
}
