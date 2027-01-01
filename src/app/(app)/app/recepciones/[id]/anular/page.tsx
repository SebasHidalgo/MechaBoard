import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { KeptForm } from "@/components/kept-form";
import { NotFoundHere } from "@/components/page-answers";
import { ShopShown } from "@/components/session-guard";
import { buttonVariants } from "@/components/ui/button";
import { HowItWorks } from "@/components/ui/how-it-works";
import { Notice } from "@/components/ui/notice";
import { PageHeader } from "@/components/ui/page-header";
import { receptionNumber } from "@/lib/acceptance";
import { plateShown } from "@/lib/customer-display";
import { orderNumber } from "@/lib/orders";
import { receptionHref } from "@/lib/reception";
import { requireShopSession } from "@/server/auth/session";
import { carriedAnswer } from "@/server/actions/carry";
import { newFormToken } from "@/server/actions/once";
import { receptionById } from "@/server/modules/receptions/receptions";
import { roleName } from "@/shared/roles";
import { VoidForm } from "../../VoidForm";

export const metadata: Metadata = {
  title: "Anular recepción",
  robots: { index: false },
};
export const instant = false;

const HOW = [
  "La recepción queda anulada, con quién la anuló, cuándo y por qué.",
  "Su orden de trabajo se anula con ella: se puede leer, y ya no cambia.",
  "Conserva su número, que no se usa de nuevo: la numeración sigue sin saltos.",
  "Lo anotado y lo que aceptó el cliente quedan para consulta; ya no cuenta como la última visita del vehículo.",
];

// Why this person may not void it now: the page's own state (R12, R16).
const CLOSED = {
  anulada: {
    title: "Esta recepción ya está anulada",
    text: "Su página dice quién la anuló, cuándo y por qué.",
  },
  rol: {
    title: `Anular una recepción es para ${roleName("owner")} y ${roleName("admin")}`,
    text: `Si se recibió por error, pídaselo a ${roleName("admin")} o al ${roleName("owner")}.`,
  },
  entregada: {
    title: "Su vehículo ya se entregó",
    text: "Una recepción cuya orden se entregó ya no se anula: la visita queda como fue. Si la entrega fue un error, se puede reabrir desde la orden, solo el mismo día en que se entregó.",
  },
  borrado: {
    title: "Los datos de su cliente se borraron",
    text: "Una recepción cuyo cliente se borró ya no se anula: no se le escribe nada nuevo, ni el motivo.",
  },
} as const;

// Voiding a received reception (F2-H2, R12): the owner's and the admin's, with its reason.
export default async function Page({
  params,
  searchParams,
}: PageProps<"/app/recepciones/[id]/anular">) {
  await connection();
  const { ctx } = await requireShopSession();
  const { id } = await params;
  const r = await receptionById(ctx, id);
  if (!r) return <NotFoundHere />;
  const number = receptionNumber(r.number);
  const back = { href: receptionHref(r.id), label: `Recepción ${number}` };
  const header = (
    <PageHeader
      back={back}
      title={`Anular la recepción ${number}`}
      lead={
        <>
          <span className="plate-text">
            {plateShown(r.vehicle.plate, r.vehicle.noPlate)}
          </span>
          , {r.vehicle.line}
        </>
      }
    />
  );
  // Voided already, a role that does not void, or its customer erased: the page's own state.
  if (r.voidClosed) {
    const closed = CLOSED[r.voidClosed];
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
  return (
    <div className="grid gap-8 md:gap-10">
      <ShopShown shopId={ctx.shopId} />
      {header}
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-10">
        <div className="rounded-panel border-2 border-border-strong bg-surface-raised p-4 sm:p-6 lg:p-8">
          <KeptForm
            owner={`${ctx.profileId}:${ctx.shopId}`}
            name="anular"
            answer={await carriedAnswer(await searchParams)}
          >
            <VoidForm
              shopId={ctx.shopId}
              receptionId={r.id}
              number={number}
              order={orderNumber(r.number)}
              formToken={newFormToken()}
              cancelHref={back.href}
            />
          </KeptForm>
        </div>
        <HowItWorks lines={HOW} />
      </div>
    </div>
  );
}
