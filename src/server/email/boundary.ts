import "server-only";
import { brand } from "@/lib/brand";

// e2e fakes Resend and the pilot form's database here, so CI touches no network; never on Vercel, whose previews share production's database.
export const fakeBoundary = () =>
  process.env.PILOT_FAKE === "1" && !process.env.VERCEL_ENV;

// Without a domain, Resend's onboarding address only delivers to the account's own address.
export const fromAddress = () =>
  process.env.APP_EMAIL_FROM || "onboarding@resend.dev";
// The sender's name is the brand's, or a shop's «<taller> vía <brand>» (F2-J4).
export const envelope = (fromName: string = brand.name) => ({
  from: `${fromName.replace(/["<>\r\n]/g, "")} <${fromAddress()}>`,
  replyTo: brand.email,
});
