import "server-only";
import { brand } from "@/lib/brand";
import { logFailure } from "@/server/log";
import { supabaseServer } from "./supabase";

// Administración's second factor: authenticator apps (TOTP) through Auth (docs/deploy.md, "Two factors").

export type Factor = { id: string; name: string; createdAt: Date };

// The person's authenticator apps: the confirmed ones, and any left half-enrolled.
export async function ownFactors() {
  const supabase = await supabaseServer();
  const { data, error } = await supabase.auth.mfa.listFactors();
  if (error) throw error;
  const totp = data.all.filter((f) => f.factor_type === "totp");
  return {
    verified: totp
      .filter((f) => f.status === "verified")
      .map((f): Factor => ({
        id: f.id,
        name: f.friendly_name ?? "",
        createdAt: new Date(f.created_at),
      })),
    unverified: totp.filter((f) => f.status !== "verified").map((f) => f.id),
  };
}

// A new app to scan; names must be unique, so a half-enrolled one goes first.
export async function enrolFactor(name: string) {
  const supabase = await supabaseServer();
  for (const factorId of (await ownFactors()).unverified)
    await supabase.auth.mfa.unenroll({ factorId });
  const { data, error } = await supabase.auth.mfa.enroll({
    factorType: "totp",
    friendlyName: name,
    issuer: brand.name,
  });
  if (error) throw error;
  return { factorId: data.id, uri: data.totp.uri };
}

// One of the person's apps gone; Auth itself refuses a confirmed one without this session's second factor.
export async function unenrolFactor(factorId: string) {
  const supabase = await supabaseServer();
  const { error } = await supabase.auth.mfa.unenroll({ factorId });
  if (error?.code === "mfa_factor_not_found") return "gone";
  if (error) throw error;
  return "removed";
}

export type CodeCheck = "ok" | "wrong_code" | "too_many" | "expired";

const checkOf = (code: string | undefined): CodeCheck => {
  if (
    code === "mfa_verification_failed" ||
    code === "mfa_verification_rejected"
  )
    return "wrong_code";
  if (code === "over_request_rate_limit" || code === "too_many_requests")
    return "too_many";
  if (code === "mfa_factor_not_found" || code === "mfa_challenge_expired")
    return "expired";
  logFailure("auth.mfa_failed", { detail: code ?? "unknown" });
  throw new Error(`MFA check failed: ${code ?? "unknown"}`);
};

// One request for both steps: Auth wants the challenge and its answer from the same address.
export async function checkFactor(
  factorId: string,
  code: string,
): Promise<CodeCheck> {
  const supabase = await supabaseServer();
  const { error } = await supabase.auth.mfa.challengeAndVerify({
    factorId,
    code,
  });
  return error ? checkOf(error.code) : "ok";
}

// The session's second factor: whichever confirmed app the code came from.
export async function checkAnyFactor(code: string): Promise<CodeCheck> {
  const { verified } = await ownFactors();
  let last: CodeCheck = "expired";
  for (const f of verified) {
    last = await checkFactor(f.id, code);
    if (last === "ok" || last === "too_many") return last;
  }
  return last;
}
