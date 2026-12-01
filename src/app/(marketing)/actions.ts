"use server";

import { headers } from "next/headers";
import { z } from "zod";
import { HONEYPOT, PILOT_REFUSED } from "@/lib/pilot";
import { publicAction, Refusal } from "@/server/actions/build";
import { track } from "@/server/analytics";
import { logFailure } from "@/server/log";
import {
  clientIp,
  hashIp,
  pilotDeps,
  pilotFormStore,
} from "@/server/modules/pilot/deps";
import { submitPilot } from "@/server/modules/pilot/submit";

const LIMITED = PILOT_REFUSED.limitado.text;
// With the scripts the form keeps what was typed; without them (a 303) it cannot (PILOT_REFUSED.fallo).
const FAILED =
  "No pudimos enviar su solicitud. Intente de nuevo en unos minutos; sus datos siguen en el formulario.";

// submitPilot checks the fields after the honeypot, so a bot gets the same answer as a person.
export const requestPilot = publicAction(
  {
    schema: z.record(z.string(), z.string()),
    // A bot (the honeypot) saves and sends nothing: no token row to keep for it.
    once: { name: "pilot", when: (form) => !form[HONEYPOT] },
    onceStore: async () => pilotFormStore(clientIp(await headers())),
    after: () => "/?enviado=1#demo",
    refused: ({ options }) =>
      options.reason === "limited"
        ? "/?piloto=limitado#demo"
        : options.reason === "failed"
          ? "/?piloto=fallo#demo"
          : undefined,
  },
  async (form) => {
    const ip = clientIp(await headers());
    let ipHash: string;
    try {
      ipHash = hashIp(ip);
    } catch (e) {
      logFailure("pilot.config", {
        detail: e instanceof Error ? e.message : "unknown",
      });
      throw new Refusal(FAILED, { reason: "failed" });
    }
    const answer = await submitPilot(form, ipHash, pilotDeps(ipHash));
    if (answer.status === "invalid")
      throw new Refusal(Object.values(answer.errors)[0] ?? FAILED, {
        fieldErrors: answer.errors,
      });
    if (answer.status === "limited")
      throw new Refusal(LIMITED, { tone: "warning", reason: "limited" });
    if (answer.status === "error")
      throw new Refusal(FAILED, { reason: "failed" });
    // A bot (the honeypot) gets the same answer, and counts for nothing.
    if (!form[HONEYPOT]) await track("pilot_form_sent");
    return null;
  },
);
