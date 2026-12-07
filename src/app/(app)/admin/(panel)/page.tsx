import type { Metadata } from "next";
import {
  CheckCircle,
  ClipboardText,
  EnvelopeSimple,
  Sparkle,
  WhatsappLogo,
} from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";
import { connection } from "next/server";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { MECHANICS } from "@/lib/pilot";
import { adminSession } from "@/server/modules/admin/access";
import {
  ADMIN_LISTS,
  listPilotRequests,
} from "@/server/modules/admin/invitations";
import { Empty, Facts, Table, actionsClass, day, rowClass } from "./parts";

export const metadata: Metadata = {
  title: "Solicitudes",
};

export const instant = false;

const mechanics = (value: string) =>
  MECHANICS.find((m) => m.value === value)?.label ?? value;
const wa = (number: string) => `https://wa.me/506${number.replace(/\D/g, "")}`;
const GRID =
  "lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1.3fr)_8.5rem_minmax(0,1.2fr)]";

// The pilot form's requests: talk on WhatsApp, then invite from one (R11).
export default async function Page() {
  await connection();
  const gate = await adminSession();
  if (!gate.ok) return null;
  const requests = await listPilotRequests(gate.ctx);
  const fresh = requests.filter((r) => !r.invited && !r.clientSince).length;
  return (
    <div className="grid gap-8 md:gap-10">
      <PageHeader
        title="Solicitudes piloto"
        lead="Las del formulario de la página. Se borran solas a los 12 meses, salvo las que ya son talleres."
        aside={
          <Facts
            items={[
              { value: fresh, label: fresh === 1 ? "nueva" : "nuevas" },
              {
                value: requests.length,
                label: "en total",
                cap: ADMIN_LISTS.requests,
              },
            ]}
          />
        }
      />
      <div>
        {requests.length ? (
          <Table
            label="Solicitudes piloto"
            heads={["Persona y taller", "Contacto", "Estado", ""]}
            grid={GRID}
          >
            {requests.map((r) => (
              <li key={r.id} className={rowClass(GRID)}>
                <div className="flex min-w-0 items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-bold break-words">{r.name}</p>
                    <p className="text-app-label break-words text-ink-muted">
                      {r.shop}
                    </p>
                  </div>
                  <span className="lg:hidden">
                    <State invited={r.invited} open={!!r.clientSince} />
                  </span>
                </div>
                <div className="text-app-label">
                  <p className="numeric">
                    WhatsApp {r.whatsapp} · {mechanics(r.mechanics)} mecánicos
                  </p>
                  <p className="text-ink-muted">Llegó el {day(r.createdAt)}</p>
                </div>
                <span className="hidden lg:block">
                  <State invited={r.invited} open={!!r.clientSince} />
                </span>
                <div className={actionsClass}>
                  <Button asChild variant="outline" size="sm">
                    <a
                      href={wa(r.whatsapp)}
                      rel="noopener noreferrer"
                      target="_blank"
                    >
                      <WhatsappLogo aria-hidden="true" weight="bold" />
                      WhatsApp
                    </a>
                  </Button>
                  {!r.invited && (
                    <Button asChild variant="ink" size="sm">
                      <Link href={`/admin/invitar?solicitud=${r.id}`}>
                        Invitar
                      </Link>
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </Table>
        ) : (
          <Empty icon={ClipboardText}>
            Todavía no llegan solicitudes del formulario.
          </Empty>
        )}
      </div>
    </div>
  );
}

function State({ invited, open }: { invited: boolean; open: boolean }) {
  if (open)
    return (
      <Badge tone="ok" size="sm" tail={false} icon={CheckCircle}>
        Taller abierto
      </Badge>
    );
  if (invited)
    return (
      <Badge tone="plain" size="sm" tail={false} icon={EnvelopeSimple}>
        Invitada
      </Badge>
    );
  return (
    <Badge tone="wait" size="sm" tail={false} icon={Sparkle}>
      Nueva
    </Badge>
  );
}
