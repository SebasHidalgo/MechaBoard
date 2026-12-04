import "server-only";
import { saveCodeRequest, withJob } from "@/server/db";
import { hashEmail, hashIp } from "@/server/ip";
import { logStep } from "@/server/log";

/** Guillermo's default, changeable: sign-in codes in an hour from one IP. @internal */
export const CODE_REQUESTS_PER_IP = 10;
/** And for one address. @internal */
export const CODE_REQUESTS_PER_EMAIL = 5;
const HOUR = 3_600_000;

/** Counts this request before Auth is asked; or which hour's share is used, the IP's or the address's (docs/tenancy.md, "Sign-in codes"). */
export const countCodeRequest = (ip: string, email: string) =>
  saveCodeRequest(hashIp(ip), hashEmail(email), new Date(Date.now() - HOUR), {
    ip: CODE_REQUESTS_PER_IP,
    email: CODE_REQUESTS_PER_EMAIL,
  });

/** /privacidad: none is kept past the hour the limit counts, give or take the day the job waits. */
export async function deleteOldCodeRequests() {
  const deleted = await withJob(
    "code_request_retention",
    (tx) => tx.$executeRaw`DELETE FROM code_requests`,
  );
  logStep("job.code_request_retention", { deleted });
  return deleted;
}
