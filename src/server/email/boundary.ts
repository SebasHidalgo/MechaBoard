import "server-only";
import { brand } from "@/lib/brand";

// e2e replaces the outside world here (Resend, and the pilot form's database), so CI touches no
// network. Never on Vercel production.
export const fakeBoundary = () =>
  process.env.PILOT_FAKE === "1" && process.env.VERCEL_ENV !== "production";

// Who every email the app sends comes from, and where a reply goes: the public contact address.
// Without a domain, Resend's onboarding address only delivers to the account's own address.
export const envelope = () => ({
  from: `${brand.name} <${process.env.APP_EMAIL_FROM || "onboarding@resend.dev"}>`,
  replyTo: brand.email,
});
