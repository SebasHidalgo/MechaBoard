import "server-only";
import { headers } from "next/headers";
import { after } from "next/server";
import { Refusal } from "@/server/actions/refusal";
import { signInAllowed } from "@/server/db/guest";
import { clientIp } from "@/server/ip";
import { logFailure, logStep } from "@/server/log";
import { allowSignUpFrom } from "@/server/modules/invitations/accept";
import { countCodeRequest } from "@/server/modules/signin/limit";
import { CODE_LIMIT, TOO_MANY_CODES, codeRefusal } from "./code-step";
import { teamLinkToken } from "./rules";
import { supabaseServer } from "./supabase";

export const SENT_ERROR =
  "No pudimos enviar el código. Intente de nuevo en unos minutos.";

// Ours first: a full hour never reaches Auth, nor spends its email budget; an IP's full hour is refused, and so is a second code for the address within its minute (the database's, whatever a cookie says).
async function counted(address: string) {
  const answer = await countCodeRequest(clientIp(await headers()), address);
  if (answer === "ip")
    throw new Refusal(CODE_LIMIT.message, {
      reason: CODE_LIMIT.reason,
      tone: "warning",
    });
  if (answer === "soon")
    throw new Refusal(TOO_MANY_CODES.message, {
      reason: TOO_MANY_CODES.reason,
      tone: "warning",
    });
  return answer;
}

/** A shop invitation's own address (R6): sent now, with an account made for it if it has none. */
export async function sendCodeTo(address: string) {
  if ((await counted(address)) === "email")
    throw new Refusal(CODE_LIMIT.message, {
      reason: CODE_LIMIT.reason,
      tone: "warning",
    });
  const sentAt = Date.now();
  const supabase = await supabaseServer();
  const { error } = await supabase.auth.signInWithOtp({
    email: address,
    options: { shouldCreateUser: true },
  });
  if (!error) return sentAt;
  const refused = codeRefusal(error.code, sentAt);
  if (refused)
    throw new Refusal(refused.message, {
      reason: refused.reason,
      tone: "warning",
    });
  logFailure("auth.otp_failed", {
    detail: error.code ?? String(error.status ?? "unknown"),
  });
  throw new Refusal(SENT_ERROR);
}

/** /entrar's code: one answer at once for every address, the check and the send after it (docs/tenancy.md, "Sign-in codes"). */
export async function askCodeFor(address: string, next?: string) {
  const answer = await counted(address);
  const sentAt = Date.now();
  if (answer === "email") return { sentAt, full: true };
  const link = teamLinkToken(next);
  const supabase = await supabaseServer();
  after(async () => {
    // The allowance Auth's hook will find: only an open link's sign-up makes an account.
    const create = link !== undefined && (await allowSignUpFrom(link, address));
    if (!create && !(await signInAllowed(address))) {
      logStep("auth.code_withheld", {});
      return;
    }
    const { error } = await supabase.auth.signInWithOtp({
      email: address,
      options: { shouldCreateUser: create },
    });
    // An invitation's address with no account yet: this path makes none, and its link does.
    if (error?.code === "otp_disabled") logStep("auth.code_withheld", {});
    else if (error)
      logFailure("auth.otp_failed", {
        detail: error.code ?? String(error.status ?? "unknown"),
      });
  });
  return { sentAt, full: false };
}

/** «Otro código» for a shop invitation's address: as its link sends it while the address still has an invitation or an account; else as /entrar. */
export async function resendCodeTo(address: string, next?: string) {
  if (await signInAllowed(address))
    return { sentAt: await sendCodeTo(address), full: false, sent: true };
  return { ...(await askCodeFor(address, next)), sent: false };
}
