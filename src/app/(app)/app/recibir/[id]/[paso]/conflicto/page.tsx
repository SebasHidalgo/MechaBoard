import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { Button } from "@/components/ui/button";
import { AnswerToast } from "@/components/ui/toast";
import { refusalToast } from "@/lib/answer";
import { PageHeader } from "@/components/ui/page-header";
import { ShopShown } from "@/components/session-guard";
import { stepBySlug, stepHref } from "@/lib/reception";
import { differing, NO_VALUES, otherOf, STEP_FIELDS } from "@/lib/step-values";
import { requireShopSession } from "@/server/auth/session";
import { carriedAnswer } from "@/server/actions/carry";
import { newFormToken } from "@/server/actions/once";
import { conflictOf, draftById } from "@/server/modules/receptions/receptions";
import { can } from "@/shared/permissions";
import { dropConflictAction, saveStepAction } from "../../../actions";
import { CompareList } from "../../../CompareList";
import { ReceiveNoAccess, valuesOf } from "../../../parts";

export const metadata: Metadata = {
  title: "Recibir",
  robots: { index: false },
};
export const instant = false;

// A save without scripts that met another person's (F2-F2): the same choice as the dialog, as a page; what was typed waits here.
export default async function Page({
  params,
  searchParams,
}: PageProps<"/app/recibir/[id]/[paso]/conflicto">) {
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
  if (!step || step.n < 2) notFound();
  const n = step.n as 2 | 3 | 4;
  const [d, kept] = await Promise.all([
    draftById(ctx, id),
    conflictOf(ctx, id),
  ]);
  if (!d) redirect("/app/recibir?aviso=recepcion-no-esta");
  if (!kept || kept.step !== n) redirect(stepHref(id, n));
  const theirs = valuesOf(d);
  const mine = { ...NO_VALUES, ...kept.typed };
  const differ = differing(n, theirs, mine);
  const other = otherOf(d.updatedBy, ctx.profileId);
  const said = refusalToast(await carriedAnswer(await searchParams));
  return (
    <div className="grid max-w-3xl gap-6 md:gap-8">
      <ShopShown shopId={ctx.shopId} />
      {said && <AnswerToast {...said} id="conflicto" />}
      <PageHeader
        back={{ href: stepHref(id, n), label: step.title }}
        title={`${other.name} guardó este paso antes que usted`}
        lead="Elija con cuál se queda. Lo que usted escribió no se ha perdido."
      />
      <CompareList
        other={other}
        fields={differ.length ? differ : STEP_FIELDS[n]}
        theirs={theirs}
        mine={mine}
      />
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <form action={dropConflictAction}>
          <input type="hidden" name="shopId" value={ctx.shopId} />
          <input type="hidden" name="receptionId" value={id} />
          <input type="hidden" name="step" value={n} />
          <Button
            type="submit"
            variant="outline"
            size="lg"
            className="w-full sm:w-auto"
          >
            Usar lo de {other.of}
          </Button>
        </form>
        <form action={saveStepAction}>
          <input type="hidden" name="shopId" value={ctx.shopId} />
          <input type="hidden" name="receptionId" value={id} />
          <input type="hidden" name="step" value={n} />
          <input type="hidden" name="revision" value={d.revision} />
          <input type="hidden" name="formToken" value={newFormToken()} />
          <input type="hidden" name="replace" value="1" />
          <input type="hidden" name="stay" value="1" />
          {STEP_FIELDS[n].map((f) => (
            <input key={f} type="hidden" name={f} value={mine[f]} />
          ))}
          <Button type="submit" size="lg" className="w-full sm:w-auto">
            Guardar lo mío
          </Button>
        </form>
      </div>
    </div>
  );
}
