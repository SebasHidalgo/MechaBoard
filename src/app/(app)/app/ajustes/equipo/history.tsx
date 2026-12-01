import { brand } from "@/lib/brand";
import { roleLabel } from "@/shared/roles";
import type { HistoryPage } from "@/server/modules/shops/members";
import { Notice } from "@/components/ui/notice";

type Event = HistoryPage["events"][number];

const FIELDS: Record<string, string> = {
  name: "el nombre",
  canton: "la ubicación",
  phone: "el teléfono",
};
const list = new Intl.ListFormat("es", { type: "conjunction" });

const when = new Intl.DateTimeFormat("es-CR", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "America/Costa_Rica",
});

// A person who left has no name any more; no actor at all is a change made outside the app.
function describeEvent(e: Event) {
  const gone = "alguien que ya no está";
  const actor = e.actorName ?? (e.actorId ? gone : brand.name);
  const subject = e.subjectName ?? gone;
  const to = e.toRole ? roleLabel(e.toRole) : "";
  const from = e.fromRole ? roleLabel(e.fromRole) : "";
  const self = e.actorId !== null && e.actorId === e.subjectId;
  switch (e.action) {
    case "member.added":
      return self
        ? `${actor} entró al taller como ${to}.`
        : `${actor} agregó a ${subject} como ${to}.`;
    case "member.role_changed":
      return self
        ? `${actor} pasó de ${from} a ${to}.`
        : `${actor} cambió a ${subject} de ${from} a ${to}.`;
    case "member.removed":
      return `${actor} quitó del taller a ${subject} (${from}).`;
    case "member.left":
      return `${subject} salió del taller (${from}).`;
    case "invitation.created":
      return e.detail
        ? `${actor} invitó por correo a ${e.detail} como ${to}.`
        : `${actor} invitó con un enlace como ${to}.`;
    case "invitation.emailed":
      return `${actor} envió el correo de invitación a ${e.detail ?? "la persona invitada"} (${to}).`;
    case "invitation.accepted":
      return `${actor} aceptó una invitación como ${to}.`;
    case "invitation.revoked":
      return `${actor} revocó una invitación de ${to}.`;
    case "shop.updated":
      return `${actor} cambió ${list.format(
        (e.detail ?? "").split(",").map((f) => FIELDS[f] ?? f),
      )} del taller.`;
    default:
      return e.action;
  }
}

export function HistoryList({ events }: { events: Event[] }) {
  if (events.length === 0)
    return <Notice>Todavía no hay nada que contar.</Notice>;
  return (
    <ol className="grid gap-1 border-l-4 border-border-strong pl-4">
      {events.map((e) => (
        <li key={e.id} className="py-1.5">
          <p>{describeEvent(e)}</p>
          <p className="numeric text-app-meta text-ink-muted">
            {when.format(e.createdAt)}
          </p>
        </li>
      ))}
    </ol>
  );
}
