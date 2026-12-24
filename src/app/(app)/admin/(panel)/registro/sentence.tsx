import { Email } from "@/components/ui/email";
import { TrailText } from "@/components/ui/trail-text";
import { linked, unknownEvent } from "@/lib/line";
import type { AdminLogEntry } from "@/server/modules/admin/invitations";

// The address in full from the invitation while it exists; after, the log's own masked one (/privacidad).
export function registroSentence(e: AdminLogEntry) {
  const who = e.actorName ?? "Alguien que ya no está";
  const address = e.email ?? e.emailMasked;
  const to = address ? <Email address={address} /> : "un correo";
  // Its shop links to the row Administración lists: Talleres once open, else the invitation's.
  const href = e.shopId
    ? `/admin/talleres#taller-${e.shopId}`
    : e.invitationListed
      ? `/admin/invitaciones#invitacion-${e.invitationId}`
      : null;
  const shop = e.shopName ? (
    <TrailText line={[linked(e.shopName, href)]} />
  ) : (
    "un taller"
  );
  switch (e.action) {
    case "invitation.created":
      return (
        <>
          {who} escribió una invitación a {to} para abrir {shop}.
        </>
      );
    case "invitation.sent":
      return (
        <>
          {who} mandó la invitación a {to} para abrir {shop}.
        </>
      );
    case "invitation.resent":
      return (
        <>
          {who} mandó otra vez la invitación a {to} ({shop}), con un enlace
          nuevo.
        </>
      );
    case "invitation.revoked":
      return (
        <>
          {who} anuló la invitación a {to} ({shop}).
        </>
      );
    case "invitation.used":
      return (
        <>
          {who} usó su invitación y abrió {shop}.
        </>
      );
    default:
      return <TrailText line={unknownEvent(who)} />;
  }
}
