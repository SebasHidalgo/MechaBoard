import { brand } from "@/lib/brand";
import { roleName } from "@/shared/roles";
import type { HistoryPage } from "@/server/modules/shops/members";
import { Notice } from "@/components/ui/notice";

type Event = HistoryPage["events"][number];

const FIELDS: Record<string, string> = {
  name: "el nombre",
  canton: "la ubicación",
  phone: "el teléfono",
};
const list = new Intl.ListFormat("es", { type: "conjunction" });

const dayOf = new Intl.DateTimeFormat("es-CR", {
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "America/Costa_Rica",
});
const hourOf = new Intl.DateTimeFormat("es-CR", {
  timeStyle: "short",
  timeZone: "America/Costa_Rica",
});

// A person who left has no name any more; no actor at all is a change made outside the app.
function describeEvent(e: Event) {
  const gone = "alguien que ya no está";
  const actor = e.actorName ?? (e.actorId ? gone : brand.name);
  const subject = e.subjectName ?? gone;
  // No one's form is known here: each role by its own name.
  const to = e.toRole ? roleName(e.toRole) : "";
  const from = e.fromRole ? roleName(e.fromRole) : "";
  const self = e.actorId !== null && e.actorId === e.subjectId;
  switch (e.action) {
    case "member.added":
      return self
        ? `${actor} entró al taller con el rol ${to}.`
        : `${actor} agregó a ${subject} con el rol ${to}.`;
    case "member.role_changed":
      return self
        ? `${actor} pasó del rol ${from} al rol ${to}.`
        : `${actor} cambió a ${subject} del rol ${from} al rol ${to}.`;
    case "member.removed":
      return `${actor} quitó del taller a ${subject} (rol ${from}).`;
    case "member.left":
      return `${subject} salió del taller (rol ${from}).`;
    case "invitation.created":
      return e.detail
        ? `${actor} invitó por correo a ${e.detail} con el rol ${to}.`
        : `${actor} creó un enlace de invitación con el rol ${to}.`;
    case "invitation.emailed":
      return `${actor} envió el correo de invitación a ${e.detail ?? "la persona invitada"} (rol ${to}).`;
    case "invitation.accepted":
      return `${actor} aceptó una invitación con el rol ${to}.`;
    case "invitation.revoked":
      return `${actor} revocó una invitación con el rol ${to}.`;
    case "shop.updated":
      return `${actor} cambió ${list.format(
        (e.detail ?? "").split(",").map((f) => FIELDS[f] ?? f),
      )} del taller.`;
    default:
      return e.action;
  }
}

// Grouped by day, each line with its hour; `Day` is the heading level under the page's own.
export function HistoryList({
  events,
  Day,
}: {
  events: Event[];
  Day: "h2" | "h3";
}) {
  if (events.length === 0)
    return <Notice>Todavía no hay nada que contar.</Notice>;
  const days = Map.groupBy(events, (e) => dayOf.format(e.createdAt));
  return (
    <div className="grid gap-6">
      {[...days].map(([day, list]) => (
        <section key={day} className="grid gap-2.5">
          <div className="flex items-center gap-3">
            <Day className="text-app-label font-bold text-ink-muted first-letter:uppercase">
              {day}
            </Day>
            <span
              aria-hidden="true"
              className="h-0.5 flex-1 bg-border-subtle"
            />
          </div>
          <ol className="grid divide-y-2 divide-border-subtle overflow-hidden rounded-panel border-2 border-border-strong bg-surface-raised">
            {list.map((e) => (
              <li
                key={e.id}
                className="grid grid-cols-[4.75rem_minmax(0,1fr)] items-baseline gap-3 px-4 py-3"
              >
                <span className="justify-self-start rounded-pill border-[1.5px] border-border-subtle bg-surface-paper px-2 py-0.5 numeric text-app-meta font-bold whitespace-nowrap text-ink-muted">
                  {hourOf.format(e.createdAt)}
                </span>
                <span className="min-w-0 break-words">{describeEvent(e)}</span>
              </li>
            ))}
          </ol>
        </section>
      ))}
    </div>
  );
}
