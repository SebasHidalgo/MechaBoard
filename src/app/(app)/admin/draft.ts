import "server-only";
import { createHash } from "node:crypto";
import { invitationDraft } from "@/server/modules/admin/invitations";

// Which draft a review page showed: «Mandarla» sends that one or nothing (another tab may have changed it).
export const draftKey = (value: string | undefined) =>
  value ? createHash("sha256").update(value).digest("hex") : "";

// The invitation being reviewed: what the admin typed, in this browser only.
export function readDraft(value: string | undefined) {
  if (!value) return null;
  try {
    const d = invitationDraft.safeParse(
      JSON.parse(Buffer.from(value, "base64url").toString("utf8")),
    );
    return d.success ? d.data : null;
  } catch {
    return null;
  }
}
