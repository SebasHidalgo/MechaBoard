"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { acceptanceErrors } from "@/lib/acceptance";
import {
  type Correctable,
  correctHref,
  isCorrectable,
  VOID_REASON_MAX,
  voidHref,
} from "@/lib/corrections";
import type { FlashCode } from "@/lib/flash";
import { baseIn } from "@/lib/form-changes";
import {
  estimateHref,
  receptionFieldErrors,
  receptionHref,
} from "@/lib/reception";
import { appUrl } from "@/lib/app-url";
import { receiptMessage, receiptWhatsApp } from "@/lib/receipt-link";
import { sameStep, STEP_FIELDS, type StepValues } from "@/lib/step-values";
import { Refusal, shopAction } from "@/server/actions/build";
import {
  addLinkEmail,
  makeLink,
  revokeLink,
} from "@/server/modules/receptions/links";
import {
  correctReception,
  receptionById,
  setEstimate,
  voidReception,
} from "@/server/modules/receptions/receptions";
import {
  COULD_NOT_SAVE,
  SAVED_ELSEWHERE,
} from "@/server/modules/shops/messages";
import { valuesOf } from "../recibir/parts";

// A received reception corrected or voided (F2-H2, R12): a field's problem at its field; one that changed meanwhile lands on its page, said.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const sent = z.record(z.string(), z.string());
const PAGE: [string, "page"] = ["/app/recepciones/[id]", "page"];

// What the page showed is no longer so: voided, reception's day over, or its customer erased.
const AWAY: Partial<Record<string, FlashCode>> = {
  "recepcion.anulada": "correccion-anulada",
  "correccion.plazo": "correccion-plazo",
  "cliente.borrado": "correccion-borrado",
};
const NOT_HERE = "Esa recepción no está en el taller.";
// Answers that belong to no field.
const SAID: Partial<Record<string, string>> = {
  "recepcion.no-esta": NOT_HERE,
  "correccion.igual":
    "No hay nada que corregir: es lo mismo que ya está anotado.",
};
const VOID_ERRORS: Record<string, string> = {
  reason: "Escriba por qué la anula.",
  "reason.largo": `Escriba ${VOID_REASON_MAX} caracteres o menos.`,
};

function refuseFields(
  codes: string[],
  words: Partial<Record<string, string>>,
): never {
  const fieldErrors = Object.fromEntries(
    Object.entries(words).filter((w): w is [string, string] => !!w[1]),
  );
  throw new Refusal(Object.values(fieldErrors)[0] ?? COULD_NOT_SAVE, {
    fieldErrors,
    reason: codes.join(","),
  });
}

// Saved by someone else since the page showed it (docs/forms.md, "Someone else's save"): drawn again, the form compares.
const stale = () =>
  new Refusal(SAVED_ELSEWHERE, {
    reason: "recepcion.cambio",
    rowChanged: true,
    tone: "warning",
  });

// «Guardar corrección»: one part as its page showed it (the revision), then the reception's page with the correction listed.
export const correctReceptionAction = shopAction(
  {
    schema: sent,
    once: "receptionCorrect",
    revalidate: [["/app/recepciones/[id]/corregir", "page"]],
    page: (form) => {
      const id = String(form.get("receptionId") ?? "");
      const n = Number(form.get("step"));
      return UUID.test(id) && isCorrectable(n) ? correctHref(id, n) : null;
    },
  },
  async (sentForm, { ctx }) => {
    const id = sentForm.receptionId ?? "";
    const step = Number(sentForm.step);
    // «Lo trae otra persona» off: the customer brought it, whatever the hidden fields hold (F2-F4).
    const form =
      step === 2 && sentForm.broughtBy !== "1"
        ? { ...sentForm, broughtByName: "", broughtByPhone: "" }
        : sentForm;
    let answer = await correctReception(ctx, id, step, form);
    if (!answer.ok && answer.codes.includes("recepcion.cambio")) {
      const r = isCorrectable(step) ? await receptionById(ctx, id) : null;
      // Another part, or the estimated date: this one is as the page drew it, so it is saved over the newer revision.
      const base = baseIn<StepValues>(form, STEP_FIELDS[step as Correctable]);
      if (r && base && sameStep(step as Correctable, valuesOf(r), base))
        answer = await correctReception(ctx, id, step, {
          ...form,
          revision: String(r.revision),
        });
    }
    if (!answer.ok) {
      if (answer.codes.includes("recepcion.cambio")) throw stale();
      const away = answer.codes.map((c) => AWAY[c]).find(Boolean);
      if (away && UUID.test(id)) {
        revalidatePath(...PAGE);
        redirect(`${receptionHref(id)}?aviso=${away}`);
      }
      const said = answer.codes.map((c) => SAID[c]).find(Boolean);
      if (said) throw new Refusal(said, { reason: answer.codes.join(",") });
      refuseFields(answer.codes, {
        ...receptionFieldErrors(answer.codes),
        ...acceptanceErrors(answer.codes),
      });
    }
    revalidatePath(...PAGE);
    redirect(`${receptionHref(id)}?aviso=recepcion-corregida`);
  },
);

// «Guardar fecha estimada» (F2-J3): the reception's page, the line in its history; a voided one, or an erased customer's, lands there, said.
export const setEstimateAction = shopAction(
  {
    schema: sent,
    once: "receptionEstimate",
    revalidate: [["/app/recepciones/[id]/fecha", "page"]],
    page: (form) => {
      const id = String(form.get("receptionId") ?? "");
      return UUID.test(id) ? estimateHref(id) : null;
    },
  },
  async (form, { ctx }) => {
    const id = form.receptionId ?? "";
    const answer = await setEstimate(ctx, id, form);
    if (!answer.ok) {
      if (answer.codes.includes("recepcion.cambio")) throw stale();
      const away = answer.codes.includes("recepcion.anulada")
        ? "fecha-anulada"
        : answer.codes.includes("cliente.borrado")
          ? "fecha-borrado"
          : null;
      if (away && UUID.test(id)) {
        revalidatePath(...PAGE);
        redirect(`${receptionHref(id)}?aviso=${away}`);
      }
      if (answer.codes.includes("recepcion.no-esta"))
        throw new Refusal(NOT_HERE, { reason: "recepcion.no-esta" });
      refuseFields(answer.codes, acceptanceErrors(answer.codes, answer.last));
    }
    revalidatePath(...PAGE);
    redirect(`${receptionHref(id)}?aviso=fecha-estimada`);
  },
);

// «Anular recepción», from its own page with the reason: its number stays, never used again.
export const voidReceptionAction = shopAction(
  {
    schema: sent,
    once: "receptionVoid",
    page: (form) => {
      const id = String(form.get("receptionId") ?? "");
      return UUID.test(id) ? voidHref(id) : null;
    },
  },
  async (form, { ctx }) => {
    const id = form.receptionId ?? "";
    const answer = await voidReception(ctx, id, form);
    if (!answer.ok) {
      const away = answer.codes.includes("recepcion.anulada")
        ? "recepcion-ya-anulada"
        : answer.codes.includes("cliente.borrado")
          ? "anulacion-borrado"
          : answer.codes.includes("orden.entregada")
            ? "anulacion-entregada"
            : null;
      if (away && UUID.test(id)) {
        revalidatePath(...PAGE);
        redirect(`${receptionHref(id)}?aviso=${away}`);
      }
      if (answer.codes.includes("recepcion.no-esta"))
        throw new Refusal(NOT_HERE, {
          reason: "recepcion.no-esta",
        });
      refuseFields(
        answer.codes,
        Object.fromEntries(
          answer.codes.flatMap((c) =>
            VOID_ERRORS[c] ? [[c.split(".")[0], VOID_ERRORS[c]]] : [],
          ),
        ),
      );
    }
    revalidatePath(...PAGE);
    redirect(`${receptionHref(id)}?aviso=recepcion-anulada`);
  },
);

// The customer's link (R10, F2-J): its words when the reception changed meanwhile.
const LINK_REFUSED = {
  "recepcion.no-esta": NOT_HERE,
  "recepcion.anulada": "Esta recepción está anulada: no se le crea un enlace.",
  "cliente.borrado": "El cliente se borró: su recepción no lleva enlace.",
  "cliente.sin-correo":
    "El cliente no tiene correo: agrégueselo para crear el enlace, porque ahí le llega el código para abrirlo.",
  "cliente.sin-whatsapp":
    "El teléfono del cliente no tiene WhatsApp: no se creó un enlace nuevo.",
} as const;
const receptionId = z.string().regex(UUID);

// «Crear enlace» and «Reenviar enlace» (F2-J2): the customer's link, shown once, and WhatsApp's chat when the phone offers it; the one before stops at once.
export const makeLinkAction = shopAction(
  {
    schema: z.object({ receptionId, via: z.literal("whatsapp").optional() }),
    once: "receptionLink",
    revalidate: [PAGE],
  },
  async (input, { ctx }) => {
    const made = await makeLink(ctx, input.receptionId, {
      byWhatsApp: input.via === "whatsapp",
    });
    if (!made.ok)
      throw new Refusal(LINK_REFUSED[made.code], {
        reason: made.code,
        // The page showed WhatsApp, or a link without the email: drawn again, it says what changed.
        ...((made.code === "cliente.sin-whatsapp" ||
          made.code === "cliente.sin-correo") && {
          rowChanged: true,
          tone: "warning",
        }),
      });
    const link = `${appUrl()}/r/${made.token}`;
    return {
      id: made.id,
      link,
      whatsapp:
        made.whatsapp &&
        receiptWhatsApp(
          made.whatsapp.phone,
          receiptMessage({ ...made.whatsapp, link }),
        ),
    };
  },
);

// «Guardar correo» (F2-J4): the customer's email, where the link's code goes, saved to them as an edit; one added meanwhile is kept and said.
export const addLinkEmailAction = shopAction(
  {
    schema: z.object({ receptionId, email: z.string().max(1000) }),
    revalidate: [PAGE],
  },
  async (input, { ctx }) => {
    const done = await addLinkEmail(ctx, input.receptionId, input.email);
    if (done.ok) return null;
    if (done.code === "email" || done.code === "email.formato")
      refuseFields([done.code], acceptanceErrors([done.code]));
    throw new Refusal(
      done.code === "cliente.con-correo"
        ? "El cliente ya tiene correo: ya puede crear el enlace."
        : LINK_REFUSED[done.code],
      {
        reason: done.code,
        rowChanged: true,
        ...(done.code === "cliente.con-correo" && { tone: "warning" }),
      },
    );
  },
);

// «Revocar»: the link stops at once; one already ended is said.
export const revokeLinkAction = shopAction(
  {
    schema: z.object({ receptionId, linkId: z.string().regex(UUID) }),
    revalidate: [PAGE],
  },
  async (input, { ctx }) => {
    if (!(await revokeLink(ctx, input.receptionId, input.linkId)))
      throw new Refusal("Ese enlace ya no servía: lo revocaron o venció.", {
        reason: "enlace.terminado",
        rowChanged: true,
        tone: "info",
      });
    return null;
  },
);
