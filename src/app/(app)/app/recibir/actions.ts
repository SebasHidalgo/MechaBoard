"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { receptionFieldErrors, resumeHref, stepHref } from "@/lib/reception";
import { Refusal, shopAction } from "@/server/actions/build";
import { NotFoundError } from "@/server/modules/customers/errors";
import {
  discardDraft,
  saveStep,
  startReception,
} from "@/server/modules/receptions/receptions";

// Receiving a vehicle (F2-F): each step saves the draft on the server; a refusal says each at its field, before the scripts too.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const sent = z.record(z.string(), z.string());
const GONE_PAGE = "/app/recibir?aviso=recepcion-no-esta";

const CHANGED =
  "Alguien más guardó esta recepción mientras usted la tenía abierta. Revise cómo quedó y guarde de nuevo.";
const ERASED =
  "El dueño de este vehículo fue borrado. Cámbielo en este paso antes de seguir.";

// A step's page, by what was sent; a draft no longer there lands on Recibir.
function stepPage(form: FormData) {
  const id = String(form.get("receptionId") ?? "");
  return UUID.test(id) ? stepHref(id, Number(form.get("step"))) : null;
}
// Recibir with the search the answer came from.
const searchPage = (form: FormData) =>
  `/app/recibir?${new URLSearchParams({ placa: String(form.get("placa") ?? "").slice(0, 40) })}`;
const gone = (refusal: Refusal | null) =>
  refusal?.options.reason === "recepcion.no-esta" ? GONE_PAGE : undefined;

function refuse(codes: string[]): never {
  if (codes.includes("recepcion.no-esta"))
    throw new Refusal(
      "Esta recepción ya no está: la descartaron, o pasó 7 días sin cambios.",
      {
        reason: "recepcion.no-esta",
      },
    );
  if (codes.includes("recepcion.cambio"))
    throw new Refusal(CHANGED, {
      reason: "recepcion.cambio",
      rowChanged: true,
      tone: "warning",
    });
  if (codes.includes("cliente.borrado"))
    throw new Refusal(ERASED, { reason: "cliente.borrado" });
  const fieldErrors = receptionFieldErrors(codes);
  throw new Refusal(Object.values(fieldErrors)[0] ?? "", {
    fieldErrors,
    reason: codes.join(","),
  });
}

// «Sí, es este», or «Seguir con esa»: one draft per vehicle, so a second start lands on the open one.
export const startReceptionAction = shopAction(
  {
    schema: z.object({ vehicleId: z.string().max(40) }),
    once: "reception",
    page: searchPage,
    refused: (refusal) =>
      refusal?.options.reason === "vehiculo.no-esta"
        ? "/app/recibir?aviso=vehiculo-no-esta"
        : undefined,
  },
  async ({ vehicleId }, { ctx }) => {
    try {
      const draft = await startReception(ctx, vehicleId);
      return redirect(resumeHref(draft.id, draft.step));
    } catch (e) {
      if (e instanceof NotFoundError)
        throw new Refusal("Ese vehículo ya no está en el taller.", {
          reason: "vehiculo.no-esta",
        });
      throw e;
    }
  },
);

// The flow's pages, drawn again after a change: one kept by the router (the browser's back) shows what was saved.
const FLOW: [string, "layout"] = ["/app/recibir", "layout"];

// «Seguir»: the step as the page showed it (its revision), then the next step.
export const saveStepAction = shopAction(
  {
    schema: sent,
    once: "receptionStep",
    page: stepPage,
    refused: gone,
    // A save refused as stale draws the page again with the saved revision.
    revalidate: [FLOW],
  },
  async (form, { ctx }) => {
    const id = form.receptionId ?? "";
    const step = Number(form.step);
    const answer = await saveStep(ctx, id, step, form);
    if (!answer.ok) refuse(answer.codes);
    revalidatePath(...FLOW);
    redirect(stepHref(id, step + 1));
  },
);

// «Descartar recepción», through its confirmation: the draft the page showed, gone with a line in the trail.
export const discardDraftAction = shopAction(
  {
    schema: z.object({
      receptionId: z.uuid(),
      revision: z.coerce.number().int().positive(),
    }),
    revalidate: [FLOW],
  },
  async ({ receptionId, revision }, { ctx }) => {
    const answer = await discardDraft(ctx, receptionId, revision);
    if (!answer.ok) refuse(answer.codes);
    return null;
  },
);
