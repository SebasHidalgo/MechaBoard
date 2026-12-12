import { ArrowLeft, Check, PencilSimple } from "@phosphor-icons/react/dist/ssr";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { buttonVariants } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { ShopShown } from "@/components/session-guard";
import { plateShown } from "@/lib/customer-display";
import { kmShown, resumeHref, STEPS, stepHref } from "@/lib/reception";
import { requireShopSession } from "@/server/auth/session";
import { draftById } from "@/server/modules/receptions/receptions";
import { can } from "@/shared/permissions";
import { ActionBar } from "../ActionBar";
import { Frame, summaryOf } from "../Frame";
import { dayOf, ReceiveNoAccess } from "../parts";

export const metadata: Metadata = {
  title: "Recibir",
  robots: { index: false },
};
export const instant = false;

// A draft past its last step built so far (F2-F): what it holds, each step changed from here; it waits in «En curso».
export default async function Page({ params }: PageProps<"/app/recibir/[id]">) {
  await connection();
  const { ctx } = await requireShopSession();
  if (!can(ctx.role, { action: "receiveVehicles" }))
    return (
      <ReceiveNoAccess title="Recibir un vehículo">
        <ShopShown shopId={ctx.shopId} />
      </ReceiveNoAccess>
    );
  const { id } = await params;
  const d = await draftById(ctx, id);
  if (!d) redirect("/app/recibir?aviso=recepcion-no-esta");
  const last = STEPS.length;
  if (d.step < last) redirect(resumeHref(d.id, d.step));
  const plate = plateShown(d.vehicle.plate, d.vehicle.noPlate);
  const lower =
    d.odometerKm !== null && d.lastKm && d.odometerKm < d.lastKm.km
      ? { km: d.odometerKm, last: d.lastKm }
      : null;
  return (
    <>
      <ShopShown shopId={ctx.shopId} />
      <Frame
        draft={d}
        current={last + 1}
        shopId={ctx.shopId}
        title="Lo anotado"
        lead={`${plate}, ${d.vehicle.line}. Queda en «En curso» para seguirla desde cualquier teléfono; cada paso se puede cambiar.`}
      >
        {lower && (
          <Notice
            tone="warning"
            title="El kilometraje es menor que la última vez"
          >
            Anotó {kmShown(lower.km)}; la última vez fueron{" "}
            {kmShown(lower.last.km)} ({dayOf.format(lower.last.at)}). Revise el
            número; si cambiaron el tablero, está bien así.
          </Notice>
        )}
        <dl className="divide-y-2 divide-border-subtle rounded-control border-2 border-border-strong bg-surface-paper">
          {STEPS.map((s) => (
            <div
              key={s.n}
              className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-4 py-3 sm:px-5"
            >
              <dt className="text-app-meta font-bold tracking-[0.12em] text-ink-muted uppercase">
                {s.title}
              </dt>
              {/* The value takes the row's whole width under its title and «Cambiar». */}
              <dd className="col-span-2 row-start-2 break-words whitespace-pre-line">
                {summaryOf(d, s.n) || "Nada anotado"}
              </dd>
              {s.n > 1 && (
                <dd className="col-start-2 row-start-1 -my-2">
                  <Link
                    href={stepHref(d.id, s.n)}
                    aria-label={`Cambiar: ${s.title}`}
                    className={buttonVariants({
                      variant: "ghost",
                      size: "sm",
                      className: "px-2",
                    })}
                  >
                    <PencilSimple aria-hidden="true" weight="bold" />
                    Cambiar
                  </Link>
                </dd>
              )}
            </div>
          ))}
        </dl>
        <ActionBar>
          <Link
            href={stepHref(d.id, last)}
            className={buttonVariants({ variant: "outline", size: "lg" })}
          >
            <ArrowLeft aria-hidden="true" weight="bold" />
            Atrás
          </Link>
          <Link
            href="/app/recibir"
            className={buttonVariants({
              size: "lg",
              className: "flex-1 lg:flex-none",
            })}
          >
            <Check aria-hidden="true" weight="bold" />
            Listo
          </Link>
        </ActionBar>
      </Frame>
    </>
  );
}
