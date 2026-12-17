"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { acceptanceErrors } from "@/lib/acceptance";
import {
  correctHref,
  isCorrectable,
  VOID_REASON_MAX,
  voidHref,
} from "@/lib/corrections";
import type { FlashCode } from "@/lib/flash";
import { receptionFieldErrors, receptionHref } from "@/lib/reception";
import { Refusal, shopAction } from "@/server/actions/build";
import {
  correctReception,
  voidReception,
} from "@/server/modules/receptions/receptions";
import { COULD_NOT_SAVE } from "@/server/modules/shops/messages";

// A received reception corrected or voided (F2-H2, R12): a field's problem at its field; one that changed meanwhile lands on its page, said.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const sent = z.record(z.string(), z.string());
const PAGE: [string, "page"] = ["/app/recepciones/[id]", "page"];

// What the page showed is no longer so: voided, corrected by someone else, reception's day over, or its customer erased.
const AWAY: Partial<Record<string, FlashCode>> = {
  "recepcion.anulada": "correccion-anulada",
  "recepcion.cambio": "correccion-cambio",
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

// «Guardar corrección»: one part as its page showed it (the revision), then the reception's page with the correction listed.
export const correctReceptionAction = shopAction(
  {
    schema: sent,
    once: "receptionCorrect",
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
    const answer = await correctReception(ctx, id, step, form);
    if (!answer.ok) {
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
