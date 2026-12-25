"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { z } from "zod";
import { acceptanceErrors } from "@/lib/acceptance";
import { PHOTO_MESSAGES } from "@/lib/photos";
import {
  conflictHref,
  GONE_PAGE,
  LAST_STEP,
  LEAVE,
  MOVE,
  MOVE_PROBLEM,
  nextStep,
  receptionFieldErrors,
  receptionHref,
  resumeHref,
  stepHref,
  stepOf,
} from "@/lib/reception";
import {
  type FormStep,
  isFormStep,
  meant,
  sameStep,
  STEP_FIELDS,
} from "@/lib/step-values";
import { Refusal, shopAction } from "@/server/actions/build";
import { logUnexpected } from "@/server/log";
import { NotFoundError } from "@/server/modules/customers/errors";
import { dropTakenOut, removePhoto } from "@/server/modules/receptions/photos";
import {
  discardDraft,
  draftById,
  dropConflict,
  keepConflict,
  receiveReception,
  restartReception,
  saveStep,
  startReception,
} from "@/server/modules/receptions/receptions";
import { valuesOf } from "./parts";

// Receiving a vehicle (F2-F): each step saves the draft on the server; a refusal says each at its field, before the scripts too.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const sent = z.record(z.string(), z.string());

const CHANGED =
  "Alguien más guardó esta recepción mientras usted la tenía abierta. Revise cómo quedó y guarde de nuevo.";
const REDRAWN =
  "El tipo del vehículo cambió, y su dibujo es otro. Revise los daños y guarde de nuevo.";
const ERASED =
  "El dueño de este vehículo fue borrado. Cámbielo en este paso antes de seguir.";
const RECEIVED =
  "Otra persona ya recibió este vehículo. Lo que usted escribió no se guardó.";
// A required step before this one, left without its answer (R8; F2-G2, F2-H3).
const EARLIER: Record<string, string> = {
  "recepcion.orden": "Primero confirme el cliente, en el paso 2.",
  "recepcion.reporte": "Primero anote lo que reporta el cliente, en el paso 3.",
  "recepcion.lectura":
    "Primero anote el kilometraje y el combustible, en el paso 4.",
  "recepcion.danos": "Primero anote los daños, en el paso 5.",
  "recepcion.pertenencias": "Primero anote las pertenencias, en el paso 6.",
  "recepcion.fotos":
    "Primero tome las fotos, o marque que no se pudieron tomar, en el paso 7.",
};
// A move to a step the list never offered (F2-I3): only a stale or forged page sends one.
const AHEAD =
  "Ese paso todavía no se puede abrir: siga en orden, con «Seguir».";
// A move or «Guardar y salir» refused at a field (F2-I3): why the person is still on the step.
const MOVED =
  "No cambió de paso: lo marcado no se puede guardar así. Corríjalo y elija el paso de nuevo.";
const LEFT =
  "No salió de la recepción: lo marcado no se puede guardar así. Corríjalo, o salga sin guardar.";

// A draft's photos gone (removed, replaced, discarded): who took them out deletes their files now; the daily job takes what fails.
const dropSoon = (ctx: Parameters<typeof dropTakenOut>[0]) =>
  after(() =>
    dropTakenOut(ctx).catch((e: unknown) =>
      logUnexpected("photo.drop_failed", e),
    ),
  );

// A step's page, by what was sent; a draft no longer there lands on Recibir.
function stepPage(form: FormData) {
  const id = String(form.get("receptionId") ?? "");
  return UUID.test(id) ? stepHref(id, Number(form.get("step"))) : null;
}
// Recibir with the search the answer came from.
const searchPage = (form: FormData) =>
  `/app/recibir?${new URLSearchParams({ placa: String(form.get("placa") ?? "").slice(0, 40) })}`;
// A draft gone lands on Recibir; one received, on its own page, said: a step's save says it was not saved.
const gone =
  (aviso: "recepcion-recibida" | "recepcion-paso-sin-guardar") =>
  (refusal: Refusal | null, form: FormData) => {
    const id = String(form.get("receptionId") ?? "");
    if (refusal?.options.reason === "recepcion.recibida" && UUID.test(id))
      return `${receptionHref(id)}?aviso=${aviso}`;
    return refusal?.options.reason === "recepcion.no-esta"
      ? GONE_PAGE
      : undefined;
  };

function refuse(codes: string[], why?: string): never {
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
  // The page is drawn again, with the drawing of the vehicle's type now.
  if (codes.includes("recepcion.dibujo"))
    throw new Refusal(REDRAWN, {
      reason: "recepcion.dibujo",
      changed: true,
      tone: "warning",
    });
  if (codes.includes("cliente.borrado"))
    throw new Refusal(ERASED, { reason: "cliente.borrado" });
  if (codes.includes("recepcion.adelante"))
    throw new Refusal(AHEAD, { reason: "recepcion.adelante" });
  const earlier = Object.keys(EARLIER).find((c) => codes.includes(c));
  if (earlier) throw new Refusal(EARLIER[earlier], { reason: earlier });
  // The page is drawn again as the received reception's notice, what was typed beside it.
  if (codes.includes("recepcion.recibida"))
    throw new Refusal(RECEIVED, {
      reason: "recepcion.recibida",
      changed: true,
      tone: "warning",
    });
  const fieldErrors = {
    ...(why && { [MOVE_PROBLEM]: why }),
    ...receptionFieldErrors(codes),
    ...acceptanceErrors(codes),
  };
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

// «Empezar otra con esto» (F2-F3): the draft to go on in; the typed text goes with the page, never through the server.
export const restartReceptionAction = shopAction(
  {
    schema: z.object({
      vehicleId: z.string().max(40),
      step: z.enum(["2", "3", "4", "5", "6"]),
    }),
    once: "receptionRestart",
  },
  async ({ vehicleId, step }, { ctx }) => {
    try {
      const d = await restartReception(
        ctx,
        vehicleId,
        Number(step) as FormStep,
      );
      // A refusal, not an answer: the page's token is given back, so a later tap finds the draft gone (F2-F4).
      if (!d.fresh)
        throw new Refusal(
          "Ya hay otra recepción de este vehículo en curso: siga en esa, desde «En curso» en Inicio.",
          { reason: "recepcion.otra-abierta", tone: "warning" },
        );
      return { id: d.id, step: d.step };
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

// «Seguir»: the step as the page showed it (its revision), then the next step. «Guardar lo mío» (replace, stay): over another's save, on the same step. A move (`ir`, `salir`): saved as typed, then the step chosen, or the page leaves (F2-I3).
export const saveStepAction = shopAction(
  {
    schema: sent,
    once: "receptionStep",
    page: stepPage,
    refused: gone("recepcion-paso-sin-guardar"),
    // A save refused as stale draws the page again with the saved revision.
    revalidate: [FLOW],
  },
  async (sentForm, { ctx }) => {
    const id = sentForm.receptionId ?? "";
    const step = Number(sentForm.step);
    // «Lo trae otra persona» off: whoever brings it is the owner, whatever its hidden fields hold (F2-F4).
    const form =
      step === 2 && sentForm.broughtBy !== "1"
        ? { ...sentForm, broughtByName: "", broughtByPhone: "" }
        : sentForm;
    const stay = form.stay === "1";
    const to = stepOf(form[MOVE]);
    const leaving = form[LEAVE] === "1";
    const moving = to !== null || leaving;
    let answer = await saveStep(ctx, id, step, form, {
      replacing: form.replace === "1",
      moving,
    });
    const noScripts = !(await headers()).has("next-action");
    const changed = (a: typeof answer) =>
      !a.ok && a.codes.includes("recepcion.cambio");
    const stale = (a: typeof answer) => changed(a) && noScripts;
    if (changed(answer) && isFormStep(step)) {
      const d = await draftById(ctx, id);
      const base = Object.fromEntries(
        STEP_FIELDS[step].map((f) => [f, form[`base_${f}`]]),
      );
      // No conflict, so saved over the newer revision: theirs is the very same, or another step, this one as the page drew it.
      const theirs = d && valuesOf(d);
      // With the scripts «Seguir» stays, as the page shows what changed; a move goes where the person chose.
      const untouched =
        (noScripts || moving) &&
        Object.values(base).every((v) => v !== undefined);
      if (
        theirs &&
        (sameStep(step, meant(form), theirs) ||
          (untouched && sameStep(step, theirs, base)))
      )
        answer = await saveStep(
          ctx,
          id,
          step,
          { ...form, revision: String(d.revision) },
          { moving },
        );
    }
    // Without scripts, what was typed waits on the conflict's own page; never in the address or a cookie (docs/forms.md).
    if (stale(answer) && isFormStep(step)) {
      await keepConflict(ctx, id, step, form);
      redirect(conflictHref(id, step));
    }
    if (!answer.ok)
      refuse(answer.codes, moving ? (leaving ? LEFT : MOVED) : undefined);
    // A mark taken out took its photo: its files go now.
    if (step === 5) dropSoon(ctx);
    revalidatePath(...FLOW);
    if (to !== null) redirect(stepHref(id, to));
    // «Guardar y salir»: the page leaves once it hears the save.
    if (leaving) return null;
    if (!stay) redirect(stepHref(id, nextStep(step)));
    // The page with scripts stays as it is; without them it opens the step again, saved.
    if (noScripts) redirect(`${stepHref(id, step)}&aviso=recepcion-lo-suyo`);
    return null;
  },
);

// «Usar lo de …» without scripts: the copy of what was typed goes, the step opens as the other person saved it.
export const dropConflictAction = shopAction(
  {
    schema: z.object({
      receptionId: z.uuid(),
      step: z.coerce.number().int().refine(isFormStep),
    }),
    // Its only form is the page without scripts: a refusal comes back there, said.
    page: (form) => {
      const id = String(form.get("receptionId") ?? "");
      const n = Number(form.get("step"));
      return UUID.test(id) && isFormStep(n) ? conflictHref(id, n) : null;
    },
  },
  async ({ receptionId, step }, { ctx }) => {
    await dropConflict(ctx, receptionId);
    redirect(`${stepHref(receptionId, step)}&aviso=recepcion-lo-otro`);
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
    if (answer.ok) dropSoon(ctx);
    // The dialog closes, and the page is drawn again as the received reception's.
    if (!answer.ok && answer.codes.includes("recepcion.recibida"))
      throw new Refusal(
        "Otra persona ya recibió este vehículo: ya no se puede descartar.",
        { reason: "recepcion.recibida", rowChanged: true, tone: "warning" },
      );
    if (!answer.ok) refuse(answer.codes);
    return null;
  },
);

// «Quitar» on a draft's photo (F2-I): one the customer saw stays (the database's MB044); without scripts, step 7 again (F2-I3).
export const removePhotoAction = shopAction(
  {
    schema: z.object({ receptionId: z.uuid(), photoId: z.uuid() }),
    page: (form) => {
      const id = String(form.get("receptionId") ?? "");
      return UUID.test(id) ? stepHref(id, 7) : null;
    },
    revalidate: [FLOW],
  },
  async ({ receptionId, photoId }, { ctx }) => {
    const answer = await removePhoto(ctx, receptionId, photoId);
    if (!answer.ok)
      throw new Refusal(PHOTO_MESSAGES[answer.problem], {
        reason: `foto.${answer.problem}`,
        tone: "warning",
      });
    dropSoon(ctx);
    if (!(await headers()).has("next-action"))
      redirect(`${stepHref(receptionId, 7)}&aviso=foto-quitada`);
    return null;
  },
);

// «Recibir» (F2-H, F2-J3): the counter's acceptance, or the customer's to come through the link; the database gives the number.
export const receiveReceptionAction = shopAction(
  {
    schema: sent,
    once: "receptionReceive",
    page: (form) => {
      const id = String(form.get("receptionId") ?? "");
      return UUID.test(id) ? stepHref(id, LAST_STEP) : null;
    },
    refused: gone("recepcion-recibida"),
    // A refusal as stale draws step 8 again with what the others saved.
    revalidate: [FLOW],
  },
  async (form, { ctx }) => {
    const id = form.receptionId ?? "";
    const answer = await receiveReception(ctx, id, form);
    // Something step 8 showed changed since: the box goes, and step 8 is drawn again with it, saying what.
    const review = answer.ok
      ? undefined
      : answer.codes.find((c) => c.startsWith("agreed."));
    if (review) {
      const fieldErrors = acceptanceErrors([review]);
      throw new Refusal(fieldErrors.agreed ?? "", {
        reason: "recepcion.cambio",
        changed: true,
        tone: "warning",
        fieldErrors,
      });
    }
    if (!answer.ok) refuse(answer.codes);
    revalidatePath(...FLOW);
    redirect(
      `${receptionHref(id)}?aviso=${answer.pending ? "recepcion-pendiente" : "recepcion-lista"}`,
    );
  },
);
