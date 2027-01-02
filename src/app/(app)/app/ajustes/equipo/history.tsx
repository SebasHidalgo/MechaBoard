import { brand } from "@/lib/brand";
import { customerOf, receptionRecordLine } from "@/lib/customer-display";
import { roleName } from "@/shared/roles";
import type { HistoryPage } from "@/server/modules/shops/members";
import { Notice } from "@/components/ui/notice";
import { TrailText } from "@/components/ui/trail-text";
import {
  fieldsNamed,
  type Line,
  line,
  linked,
  memberHref,
  unknownEvent,
} from "@/lib/line";

type Event = HistoryPage["events"][number];

const FIELDS: Record<string, string> = {
  name: "el nombre",
  canton: "la ubicación",
  phone: "el teléfono",
  whatsapp: "el WhatsApp del fijo",
};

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
function describeEvent(e: Event, team: boolean): Line {
  const gone = "alguien que ya no está";
  // A current member's name links to their row in Equipo for the roles that see it.
  const person = (id: string | null, name: string | null) =>
    name && id ? linked(name, team ? memberHref(id) : null) : null;
  const actor =
    person(e.actorId, e.actorName) ?? (e.actorId ? gone : brand.name);
  const subject = person(e.subjectId, e.subjectName) ?? gone;
  // No one's form is known here: each role by its own name.
  const to = e.toRole ? roleName(e.toRole) : "";
  const from = e.fromRole ? roleName(e.fromRole) : "";
  // How many open orders they had (R25, F3-C).
  const left = !e.detail
    ? ""
    : e.detail === "1"
      ? " 1 orden quedó sin asignar."
      : ` ${e.detail} órdenes quedaron sin asignar.`;
  const self = e.actorId !== null && e.actorId === e.subjectId;
  switch (e.action) {
    case "member.added":
      return self
        ? line`${actor} entró al taller con el rol ${to}.`
        : line`${actor} agregó a ${subject} con el rol ${to}.`;
    case "member.role_changed":
      return self
        ? line`${actor} pasó del rol ${from} al rol ${to}.`
        : line`${actor} cambió a ${subject} del rol ${from} al rol ${to}.`;
    case "member.removed":
      return line`${actor} quitó del taller a ${subject} (rol ${from}).${left}`;
    case "member.left":
      return line`${subject} salió del taller (rol ${from}).${left}`;
    case "invitation.created":
      return e.detail
        ? line`${actor} invitó por correo a ${e.detail} con el rol ${to}.`
        : line`${actor} creó un enlace de invitación con el rol ${to}.`;
    case "invitation.emailed":
      return line`${actor} envió el correo de invitación a ${e.detail ?? "la persona invitada"} (rol ${to}).`;
    case "invitation.accepted":
      return line`${actor} aceptó una invitación con el rol ${to}.`;
    case "invitation.revoked":
      return line`${actor} revocó una invitación con el rol ${to}.`;
    case "shop.updated":
      return line`${actor} cambió ${fieldsNamed(e.detail, FIELDS)} del taller.`;
    // Never which one: its data is gone (R16, F2-K).
    case "customer.erased":
      return line`${actor} borró los datos de un cliente.`;
    case "customer.expired":
      return line`${actor} borró los datos de un cliente sin recepciones en 5 años: nadie respondió el aviso en 30 días.`;
    // Whose, until they are erased (R15, R16, F2-K2).
    case "customer.kept":
      return line`${actor} decidió conservar un año más los datos de ${customerOf(e.customer)}, sin recepciones en 5 años.`;
    case "customer.exported":
      return line`${actor} descargó los datos de ${customerOf(e.customer)}.`;
    case "reception.replaced":
    case "reception.corrected":
    case "reception.estimated":
    case "reception.voided":
    case "reception.discarded":
    case "reception.erased":
    case "reception.expired":
      return receptionRecordLine(e, { team });
    default:
      return unknownEvent(actor);
  }
}

// Grouped by day, each line with its hour; `Day` is the heading level under the page's own; `team`: the viewer sees Equipo.
export function HistoryList({
  events,
  Day,
  team,
}: {
  events: Event[];
  Day: "h2" | "h3";
  team: boolean;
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
                <span className="min-w-0">
                  <TrailText line={describeEvent(e, team)} />
                </span>
              </li>
            ))}
          </ol>
        </section>
      ))}
    </div>
  );
}
