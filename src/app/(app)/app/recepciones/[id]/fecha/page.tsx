import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { KeptForm } from "@/components/kept-form";
import { LiveRefresh } from "@/components/live/live";
import { NotFoundHere } from "@/components/page-answers";
import { ShopShown } from "@/components/session-guard";
import { buttonVariants } from "@/components/ui/button";
import { HowItWorks } from "@/components/ui/how-it-works";
import { Notice } from "@/components/ui/notice";
import { PageHeader } from "@/components/ui/page-header";
import {
  crDay,
  estimateFields,
  lastEstimateDay,
  receptionNumber,
} from "@/lib/acceptance";
import { plateShown } from "@/lib/customer-display";
import { receptionHref } from "@/lib/reception";
import { requireShopSession } from "@/server/auth/session";
import { carriedAnswer } from "@/server/actions/carry";
import { newFormToken } from "@/server/actions/once";
import { receptionById } from "@/server/modules/receptions/receptions";
import { liveSince, topics } from "@/shared/live";
import { roleName } from "@/shared/roles";
import { EstimateForm } from "../../EstimateForm";

export const metadata: Metadata = {
  title: "Fecha estimada",
  robots: { index: false },
};
export const instant = false;

const HOW = [
  "Es la fecha en que se estima entregar el vehículo, después del diagnóstico.",
  "Se puede cambiar después: cada cambio queda en el historial de la recepción, con quién y cuándo.",
  "El cliente ve la última en su enlace, con la fecha en que se actualizó.",
];

// Why this person may not set it: the page's own state.
const CLOSED = {
  anulada: {
    title: "Esta recepción está anulada",
    text: "Una recepción anulada ya no lleva fecha estimada.",
  },
  rol: {
    title: `La fecha estimada la ponen ${roleName("owner")}, ${roleName("admin")} y ${roleName("reception")}`,
    text: `Con el rol ${roleName("mechanic")} usted la ve, sin cambiarla.`,
  },
  borrado: {
    title: "Los datos de su cliente se borraron",
    text: "Una recepción cuyo cliente se borró ya no lleva fecha estimada: no hay a quién informársela.",
  },
} as const;

// «Poner fecha estimada» and «Cambiar fecha estimada» (F2-J3): the shared pickers, within the receipt's year.
export default async function Page({
  params,
  searchParams,
}: PageProps<"/app/recepciones/[id]/fecha">) {
  await connection();
  const since = liveSince();
  const { ctx } = await requireShopSession();
  const { id } = await params;
  const r = await receptionById(ctx, id);
  if (!r) return <NotFoundHere />;
  const back = {
    href: receptionHref(r.id),
    label: `Recepción ${receptionNumber(r.number)}`,
  };
  const header = (
    <PageHeader
      back={back}
      title={r.promisedAt ? "Cambiar fecha estimada" : "Poner fecha estimada"}
      lead={
        <>
          <span className="numeric">{receptionNumber(r.number)}</span> ·{" "}
          <span className="plate-text">
            {plateShown(r.vehicle.plate, r.vehicle.noPlate)}
          </span>
          , {r.vehicle.line}
        </>
      }
    />
  );
  if (r.estimateClosed) {
    const closed = CLOSED[r.estimateClosed];
    return (
      <div className="grid gap-8 md:gap-10">
        <ShopShown shopId={ctx.shopId} />
        {header}
        <div className="grid max-w-2xl justify-items-start gap-5">
          <Notice title={closed.title}>{closed.text}</Notice>
          <Link
            href={back.href}
            className={buttonVariants({
              variant: "ink",
              size: "lg",
              className: "w-full sm:w-auto",
            })}
          >
            Ver la recepción
          </Link>
        </div>
      </div>
    );
  }
  const answer = await carriedAnswer(await searchParams);
  const today = crDay(new Date());
  const values = estimateFields(r.promisedAt);
  const last = r.estimates[0];
  return (
    <div className="grid gap-8 md:gap-10">
      <ShopShown shopId={ctx.shopId} />
      {/* Set by another, voided or erased meanwhile: the page says so (docs/forms.md, "Someone else's save"). */}
      <LiveRefresh
        topic={topics.customers(ctx.shopId)}
        since={since}
        ids={[r.id, ...(r.owner.id ? [r.owner.id] : [])]}
      />
      {header}
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-10">
        <div className="grid gap-5 rounded-panel border-2 border-border-strong bg-surface-raised p-4 sm:p-6 lg:p-8">
          <KeptForm
            owner={`${ctx.profileId}:${ctx.shopId}`}
            name="fecha-estimada"
            answer={answer}
            saved={values}
          >
            <EstimateForm
              shopId={ctx.shopId}
              receptionId={r.id}
              formToken={newFormToken()}
              today={today}
              // Within a year of the receipt, as the server and the database hold it.
              max={lastEstimateDay(r.receivedAt)}
              now={{
                values,
                by: last ? { id: last.actorId, name: last.by } : null,
              }}
              me={ctx.profileId}
              cancelHref={back.href}
            />
          </KeptForm>
        </div>
        <HowItWorks lines={HOW} />
      </div>
    </div>
  );
}
