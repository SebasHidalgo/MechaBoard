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
import { receptionNumber } from "@/lib/acceptance";
import { CORRECT_TITLE, isCorrectable, PART_OF } from "@/lib/corrections";
import { plateShown } from "@/lib/customer-display";
import { receptionHref } from "@/lib/reception";
import { STEP_FIELDS } from "@/lib/step-values";
import { cn } from "@/lib/utils";
import { requireShopSession } from "@/server/auth/session";
import { carriedAnswer } from "@/server/actions/carry";
import { newFormToken } from "@/server/actions/once";
import { receptionById } from "@/server/modules/receptions/receptions";
import { liveSince, topics } from "@/shared/live";
import { roleName } from "@/shared/roles";
import { ownerName, valuesOf } from "../../../recibir/parts";
import { CorrectionForm } from "../../CorrectionForm";

export const metadata: Metadata = {
  title: "Corregir recepción",
  robots: { index: false },
};
export const instant = false;

const HOW = [
  "Lo que cambie queda en la recepción: lo de antes, lo nuevo, quién lo cambió y cuándo.",
  "Lo que aceptó el cliente no cambia: el texto y su versión quedan como se aceptaron.",
  `${roleName("owner")} y ${roleName("admin")} corrigen cualquier día; ${roleName("reception")}, solo el día en que se recibió.`,
];

// Why this person may not correct it now: the page's own state (R12, R16).
const CLOSED = {
  anulada: {
    title: "Esta recepción está anulada",
    text: "Una recepción anulada ya no se corrige.",
  },
  rol: {
    title: `Corregir una recepción es para ${roleName("owner")}, ${roleName("admin")} y ${roleName("reception")}`,
    text: `Con el rol ${roleName("mechanic")} usted la ve, sin cambiarla.`,
  },
  plazo: {
    title: `${roleName("reception")} corrige solo el día en que se recibió`,
    text: `Ese día ya pasó. Para corregirla, pídaselo a ${roleName("admin")} o al ${roleName("owner")}.`,
  },
  borrado: {
    title: "Los datos de su cliente se borraron",
    text: "Una recepción cuyo cliente se borró ya no se corrige.",
  },
} as const;

// One part of a received reception, corrected (F2-H2): the step's fields as received.
export default async function Page({
  params,
  searchParams,
}: PageProps<"/app/recepciones/[id]/corregir">) {
  await connection();
  const since = liveSince();
  const { ctx } = await requireShopSession();
  const { id } = await params;
  const query = await searchParams;
  const step = Number(query.paso);
  const r = isCorrectable(step) ? await receptionById(ctx, id) : null;
  if (!r || !isCorrectable(step)) return <NotFoundHere />;
  const back = {
    href: receptionHref(r.id),
    label: `Recepción ${receptionNumber(r.number)}`,
  };
  const header = (
    <PageHeader
      back={back}
      title={CORRECT_TITLE[step]}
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
  if (r.correctionClosed) {
    const closed = CLOSED[r.correctionClosed];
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
  const answer = await carriedAnswer(query);
  const values = valuesOf(r);
  const last = r.corrections.find((c) => c.part === PART_OF[step]);
  return (
    <div className="grid gap-8 md:gap-10">
      <ShopShown shopId={ctx.shopId} />
      {/* Corrected by another, voided or erased meanwhile: the page says so (docs/forms.md, "Someone else's save"). */}
      <LiveRefresh
        topic={topics.customers(ctx.shopId)}
        since={since}
        ids={[r.id, ...(r.owner.id ? [r.owner.id] : [])]}
      />
      {header}
      <div
        className={cn(
          "grid items-start gap-6",
          step === 5
            ? "xl:grid-cols-[minmax(0,1fr)_20rem] xl:gap-10"
            : "lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-10",
        )}
      >
        <div
          className={cn(
            "grid gap-5",
            // The damages as in their own step, their drawing with the whole width: no card under 1024 px.
            step === 5
              ? "lg:rounded-panel lg:border-2 lg:border-border-strong lg:bg-surface-raised lg:p-7"
              : "rounded-panel border-2 border-border-strong bg-surface-raised p-4 sm:p-6 lg:p-8",
          )}
        >
          {step === 2 && (
            <p>
              <span className="text-ink-muted">Cliente: </span>
              <span className="font-semibold">{ownerName(r.owner)}</span>
            </p>
          )}
          <KeptForm
            owner={`${ctx.profileId}:${ctx.shopId}`}
            name={`correccion-${step}`}
            answer={answer}
            saved={STEP_FIELDS[step].map((f) => values[f])}
          >
            <CorrectionForm
              shopId={ctx.shopId}
              receptionId={r.id}
              step={step}
              formToken={newFormToken()}
              now={{
                values,
                revision: r.revision,
                by: last ? { id: last.actorId, name: last.by } : null,
              }}
              me={ctx.profileId}
              drawing={r.drawing}
              cancelHref={back.href}
            />
          </KeptForm>
        </div>
        <HowItWorks lines={HOW} />
      </div>
    </div>
  );
}
