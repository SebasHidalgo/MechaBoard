import Link from "next/link";
import { LiveRefresh, LiveRows } from "@/components/live/live";
import { buttonVariants } from "@/components/ui/button";
import { Region, RegionList, RegionTitle } from "@/components/ui/region";
import { cn } from "@/lib/utils";
import type { customersDue } from "@/server/modules/customers/retention";
import { topics } from "@/shared/live";
import { dayOf } from "../recibir/parts";
import { KeepForm } from "./KeepForm";

/** The board page's list for the owner (R15, F2-K2): whom the shop has not seen in 5 years, the day their data goes, «Conservar» and «Borrar ahora»; live. */
export function DueCustomers({
  shopId,
  since,
  due: { total, customers },
}: {
  shopId: string;
  since: number;
  due: Awaited<ReturnType<typeof customersDue>>;
}) {
  return (
    <Region className="grid gap-3">
      <RegionTitle className="font-display text-app-heading font-extrabold">
        Clientes que no vuelven hace 5 años
      </RegionTitle>
      <LiveRefresh
        topic={topics.customers(shopId)}
        since={since}
        ids={customers.map((c) => c.id)}
      />
      <p className="max-w-[65ch] text-app-label text-ink-muted">
        Si usted no responde, sus datos se borran solos. Lo que el taller
        recibió queda, sin el nombre. Si los conserva, en un año se le pregunta
        de nuevo.
      </p>
      <LiveRows>
        <RegionList className="grid gap-2">
          {customers.map((c) => (
            <li
              key={c.id}
              data-live-key={c.id}
              className="grid gap-3 rounded-control border-2 border-border-strong bg-surface-raised px-3 py-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center"
            >
              <div className="grid min-w-0 gap-0.5">
                <Link
                  href={`/app/clientes/${c.id}`}
                  className="-my-2 inline-flex min-h-tap items-center justify-self-start font-bold underline-offset-4 hover:underline focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus"
                >
                  {c.name}
                </Link>
                <p className="text-app-label text-ink-muted">
                  {c.lastReception
                    ? `Última recepción: ${dayOf.format(c.lastReception)}`
                    : `Sin recepciones. Se agregó el ${dayOf.format(c.createdAt)}`}
                </p>
                <p className="text-app-label font-semibold">
                  Se borra desde el{" "}
                  <span className="whitespace-nowrap">
                    {dayOf.format(c.erasesAt)}
                  </span>
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <KeepForm shopId={shopId} customerId={c.id} name={c.name} />
                <Link
                  href={`/app/clientes/${c.id}/borrar`}
                  aria-label={`Borrar ahora los datos de ${c.name}`}
                  className={cn(
                    buttonVariants({ variant: "ghost", size: "sm" }),
                    "px-3 text-danger",
                  )}
                >
                  Borrar ahora
                </Link>
              </div>
            </li>
          ))}
        </RegionList>
      </LiveRows>
      {total > customers.length && (
        <p className="text-app-label text-ink-muted">
          Se muestran los {customers.length} que se borran primero, de {total}.
        </p>
      )}
    </Region>
  );
}
