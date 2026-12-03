import "server-only";
import { headers } from "next/headers";
import { Refusal } from "@/server/actions/refusal";
import { clientIp } from "@/server/ip";
import { logFailure } from "@/server/log";
import { allowCodeRequest } from "@/server/modules/signin/limit";
import { CODE_LIMIT, codeRefusal } from "./code-step";
import { supabaseServer } from "./supabase";

export const SENT_ERROR =
  "No pudimos enviar el código. Intente de nuevo en unos minutos.";

// Same answer for any email. The time is from before asking: Auth's clock for the code starts then.
export async function sendCodeTo(address: string) {
  // Ours first: a full hour never reaches Auth, nor spends its email budget.
  if (!(await allowCodeRequest(clientIp(await headers()), address)))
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
