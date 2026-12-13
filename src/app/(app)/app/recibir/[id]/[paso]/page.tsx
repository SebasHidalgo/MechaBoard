import {
  ArrowLeft,
  ArrowRight,
  UserSwitch,
} from "@phosphor-icons/react/dist/ssr";
import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { KeptForm } from "@/components/kept-form";
import { buttonVariants } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { ShopShown } from "@/components/session-guard";
import { phoneShown } from "@/lib/customer-display";
import { resumeHref, stepBySlug, stepHref } from "@/lib/reception";
import { requireShopSession } from "@/server/auth/session";
import { carriedAnswer } from "@/server/actions/carry";
import { newFormToken } from "@/server/actions/once";
import {
  draftById,
  goneAs,
  type Draft,
} from "@/server/modules/receptions/receptions";
import { can } from "@/shared/permissions";
import { ActionBar } from "../../ActionBar";
import { Frame } from "../../Frame";
import {
  dayOf,
  ownerName,
  ReceiveNoAccess,
  valuesOf,
  VehicleCard,
} from "../../parts";
import { ReceptionGone } from "../../ReceptionGone";
import { StepForm } from "../../StepForm";

export const metadata: Metadata = {
  title: "Recibir",
  robots: { index: false },
};
export const instant = false;

const GONE_PAGE = "/app/recibir?aviso=recepcion-no-esta";

// «Cambiar dueño» from step 2, back to it once changed.
const ownerHref = (d: Draft) =>
  `/app/vehiculos/${d.vehicle.id}/dueno?${new URLSearchParams({ volver: stepHref(d.id, 2) })}`;

// One step of a reception (F2-F; docs/f2.md, R8): its own address, so a reload, another tab or another phone opens it as saved.
export default async function Page({
  params,
  searchParams,
}: PageProps<"/app/recibir/[id]/[paso]">) {
  await connection();
  const { ctx } = await requireShopSession();
  if (!can(ctx.role, { action: "receiveVehicles" }))
    return (
      <ReceiveNoAccess title="Recibir un vehículo">
        <ShopShown shopId={ctx.shopId} />
      </ReceiveNoAccess>
    );
  const { id, paso } = await params;
  const step = stepBySlug(paso);
  if (!step) notFound();
  const d = await draftById(ctx, id);
  // Opened anew, it lands on Recibir; drawn again under someone typing (a live update, a save), the page keeps what they typed (F2-F3).
  if (!d) {
    const h = await headers();
    if (!h.has("rsc") && !h.has("next-action")) redirect(GONE_PAGE);
    return (
      <>
        <ShopShown shopId={ctx.shopId} />
        <ReceptionGone
          shopId={ctx.shopId}
          receptionId={id}
          step={step.n}
          how={await goneAs(ctx, id)}
          formToken={newFormToken()}
        />
      </>
    );
  }
  // A step not reached yet opens where the draft stopped.
  if (step.n > d.step + 1) redirect(resumeHref(d.id, d.step));

  if (step.n === 1)
    return (
      <>
        <ShopShown shopId={ctx.shopId} />
        <Frame
          draft={d}
          current={1}
          shopId={ctx.shopId}
          title={step.title}
          lead="El que se recibe. Para otro, vuelva a Recibir y busque su placa."
        >
          <VehicleCard vehicle={d.vehicle} owner={d.owner} />
          <p className="text-app-label text-ink-muted">
            Si el dueño cambió, lo cambia en el paso 2.
          </p>
          <ActionBar>
            <Link
              href="/app/recibir"
              className={buttonVariants({ variant: "outline", size: "lg" })}
            >
              <ArrowLeft aria-hidden="true" weight="bold" />
              Atrás
            </Link>
            <Link
              href={stepHref(d.id, 2)}
              className={buttonVariants({
                size: "lg",
                className: "flex-1 lg:flex-none",
              })}
            >
              Seguir
              <ArrowRight aria-hidden="true" weight="bold" />
            </Link>
          </ActionBar>
        </Frame>
      </>
    );

  const answer = await carriedAnswer(await searchParams);
  const n = step.n as 2 | 3 | 4;
  return (
    <>
      <ShopShown shopId={ctx.shopId} />
      <Frame
        draft={d}
        current={n}
        shopId={ctx.shopId}
        title={step.title}
        lead={step.lead}
      >
        <KeptForm owner={`${ctx.profileId}:${ctx.shopId}`} answer={answer}>
          <StepForm
            shopId={ctx.shopId}
            receptionId={d.id}
            vehicleId={d.vehicle.id}
            step={n}
            revision={d.revision}
            formToken={newFormToken()}
            initial={valuesOf(d)}
            updatedBy={d.updatedBy}
            me={ctx.profileId}
            backHref={stepHref(d.id, n - 1)}
            lastKm={
              d.lastKm && { km: d.lastKm.km, at: dayOf.format(d.lastKm.at) }
            }
            lastReported={
              d.lastVisit?.reported
                ? {
                    text: d.lastVisit.reported,
                    at: dayOf.format(d.lastVisit.at),
                  }
                : null
            }
          >
            {n === 2 && <Owner draft={d} />}
          </StepForm>
        </KeptForm>
      </Frame>
    </>
  );
}

// Step 2's owner: the vehicle's, as the database holds it; an erased one is changed before going on.
function Owner({ draft: d }: { draft: Draft }) {
  const change = (
    <Link
      href={ownerHref(d)}
      className={buttonVariants({
        variant: d.owner.erased ? "primary" : "outline",
        size: d.owner.erased ? "lg" : "sm",
        className: "w-full sm:w-auto",
      })}
    >
      <UserSwitch aria-hidden="true" weight="bold" />
      Cambiar dueño
    </Link>
  );
  if (d.owner.erased)
    return (
      <div className="grid justify-items-start gap-4">
        <Notice tone="warning" title="Su dueño fue borrado">
          Antes de seguir, elija o agregue al dueño de ahora.
        </Notice>
        {change}
      </div>
    );
  return (
    <section
      aria-labelledby="dueno"
      className="grid gap-3 rounded-control border-2 border-border-strong bg-surface-paper p-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:p-5"
    >
      <div className="grid min-w-0 gap-0.5">
        <h2
          id="dueno"
          className="text-app-meta font-bold tracking-[0.12em] text-ink-muted uppercase"
        >
          Dueño
        </h2>
        <p className="font-bold break-words">
          {ownerName(d.owner)}
          {d.owner.kind === "company" && (
            <span className="font-normal text-ink-muted"> · Empresa</span>
          )}
        </p>
        {d.owner.phone && (
          <p className="numeric text-app-label font-semibold">
            {phoneShown(d.owner.phone)}
          </p>
        )}
      </div>
      {change}
    </section>
  );
}
