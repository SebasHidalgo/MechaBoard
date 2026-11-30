import "server-only";
import { brand } from "@/lib/brand";

// e2e fakes Resend and the pilot form's database here, so CI touches no network.
export const fakeBoundary = () =>
  process.env.PILOT_FAKE === "1" && process.env.VERCEL_ENV !== "production";

// Without a domain, Resend's onboarding address only delivers to the account's own address.
export const envelope = () => ({
  from: `${brand.name} <${process.env.APP_EMAIL_FROM || "onboarding@resend.dev"}>`,
  replyTo: brand.email,
});
