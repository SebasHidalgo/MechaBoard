"use server";

import { headers } from "next/headers";
import { z } from "zod";
import { publicAction, Refusal } from "@/server/actions/build";
import { logFailure } from "@/server/log";
import { hashIp, pilotDeps } from "@/server/modules/pilot/deps";
import { submitPilot } from "@/server/modules/pilot/submit";

const LIMITED =
  "Ya recibimos varias solicitudes desde esta conexión. Intente de nuevo dentro de una hora.";
const FAILED =
  "No pudimos enviar su solicitud. Intente de nuevo en unos minutos; sus datos siguen en el formulario.";

// The pilot form. Its fields are checked by submitPilot, after the honeypot: a bot gets the same
// answer as a person.
export const requestPilot = publicAction(
  { schema: z.record(z.string(), z.string()) },
  async (form) => {
    const h = await headers();
    // Vercel sets x-forwarded-for itself; the raw IP is hashed here and never kept.
    const ip =
      h.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      h.get("x-real-ip") ||
      "unknown";
    let ipHash: string;
    try {
      ipHash = hashIp(ip);
    } catch (e) {
      logFailure("pilot.config", {
        detail: e instanceof Error ? e.message : "unknown",
      });
      throw new Refusal(FAILED);
    }
    const answer = await submitPilot(form, ipHash, pilotDeps(ipHash));
    if (answer.status === "invalid")
      throw new Refusal(Object.values(answer.errors)[0] ?? FAILED, {
        fieldErrors: answer.errors,
      });
    if (answer.status === "limited") throw new Refusal(LIMITED);
    if (answer.status === "error") throw new Refusal(FAILED);
    return null;
  },
);
