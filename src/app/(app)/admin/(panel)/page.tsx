import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { MECHANICS } from "@/lib/pilot";
import { adminSession } from "@/server/modules/admin/access";
import { listPilotRequests } from "@/server/modules/admin/invitations";
import { Chip, PageHead, day, listClass } from "./parts";

export const metadata: Metadata = {
  title: "Solicitudes",
};

export const instant = false;

const mechanics = (value: string) =>
  MECHANICS.find((m) => m.value === value)?.label ?? value;
const wa = (number: string) => `https://wa.me/506${number.replace(/\D/g, "")}`;

// The pilot form's requests: talk on WhatsApp, then invite from one (R11).
export default async function Page() {
  await connection();
  const gate = await adminSession();
  if (!gate.ok) return null;
  const requests = await listPilotRequests(gate.ctx);
  return (
    <>
      <PageHead
        title="Solicitudes piloto"
        lead="Las del formulario de la página. Se borran solas a los 12 meses, salvo las que ya son talleres."
      />
      {requests.length ? (
        <ul className={listClass}>
          {requests.map((r) => (
            <li
              key={r.id}
              className="grid gap-3 p-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1.4fr)_auto_auto] lg:items-center lg:gap-6"
            >
              <div className="min-w-0">
                <p className="truncate font-bold">{r.name}</p>
                <p className="truncate text-app-label text-ink-muted">
                  {r.shop}
                </p>
              </div>
              <div className="text-app-label">
                <p className="numeric">
                  WhatsApp {r.whatsapp} · {mechanics(r.mechanics)} mecánicos
                </p>
                <p className="text-ink-muted">Llegó el {day(r.createdAt)}</p>
              </div>
              <div>
                {r.clientSince ? (
                  <Chip tone="success">Taller abierto</Chip>
                ) : r.invited ? (
                  <Chip tone="success">Invitada</Chip>
                ) : (
                  <Chip tone="plain">Nueva</Chip>
                )}
              </div>
              <div className="flex flex-wrap gap-2 lg:justify-end">
                <Button asChild variant="outline" size="sm">
                  <a
                    href={wa(r.whatsapp)}
                    rel="noopener noreferrer"
                    target="_blank"
                  >
                    WhatsApp
                  </a>
                </Button>
                {!r.invited && (
                  <Button asChild size="sm">
                    <Link href={`/admin/invitar?solicitud=${r.id}`}>
                      Invitar
                    </Link>
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <Notice>Todavía no llegan solicitudes del formulario.</Notice>
      )}
    </>
  );
}
