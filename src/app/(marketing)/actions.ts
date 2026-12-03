"use server";

import { cookies, headers } from "next/headers";
import { z } from "zod";
import {
  HONEYPOT,
  PILOT_REFUSED,
  PILOT_SENT_COOKIE,
  fieldCodes,
} from "@/lib/pilot";
import { requestOrigin } from "@/server/auth/rules";
import { publicAction, Refusal } from "@/server/actions/build";
import { track } from "@/server/analytics";
import { logFailure } from "@/server/log";
import { clientIp, hashIp } from "@/server/ip";
import { pilotDeps, pilotFormStore } from "@/server/modules/pilot/deps";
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
    // The link says sent; only the sender's browser, with this cookie, shows it (PilotSent).
    after: async () => {
      (await cookies()).set(PILOT_SENT_COOKIE, "1", {
        httpOnly: true,
        sameSite: "lax",
        secure: requestOrigin(await headers())?.protocol === "https:",
        path: "/",
        maxAge: 3600,
      });
      return "/?enviado=1#demo";
    },
    refused: ({ options }) => {
      if (options.reason === "limited") return "/?piloto=limitado#demo";
      if (options.reason === "failed") return "/?piloto=fallo#demo";
      // Each field's problem as a code, shown at the field (PilotFieldError); never what was typed.
      const codes = options.fieldErrors && fieldCodes(options.fieldErrors);
      return codes ? `/?campos=${codes}#demo` : undefined;
    },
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
