import type { Metadata } from "next";
import {
  CheckCircle,
  EnvelopeSimple,
  HourglassLow,
  Prohibit,
} from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";
import { connection } from "next/server";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Email } from "@/components/ui/email";
import { Notice } from "@/components/ui/notice";
import { PageHeader } from "@/components/ui/page-header";
import { newFormToken } from "@/server/actions/once";
import { adminSession } from "@/server/modules/admin/access";
import {
  ADMIN_LISTS,
  type AdminInvitation,
  listShopInvitations,
} from "@/server/modules/admin/invitations";
import {
  Empty,
  ListHead,
  Table,
  actionsClass,
  day,
  rowClass,
  INVITATION_GRID as GRID,
  Who,
} from "../parts";
import { PendingRow } from "./PendingRow";

export const metadata: Metadata = {
  title: "Invitaciones",
};

export const instant = false;

const HEADS = ["Taller y persona", "Correo", ""];

function Section({
  id,
  title,
  empty,
  children,
}: {
  id: string;
  title: string;
  empty: string;
  children: React.ReactNode[];
}) {
  return (
    <section aria-labelledby={id} className="grid gap-3">
      <ListHead id={id} title={title} count={children.length} />
      {children.length ? (
        <Table labelledBy={id} heads={HEADS} grid={GRID}>
          {children}
        </Table>
      ) : (
        <p className="rounded-panel border-2 border-dashed border-border-field px-5 py-4 text-app-label text-ink-muted">
          {empty}
        </p>
      )}
    </section>
  );
}

// An existing account's invitation names no one: the account has its own name.
const named = (i: AdminInvitation) =>
  i.personName ?? "Cuenta existente: otro taller";

// Every invitation to open a shop, by what became of it (R11).
export default async function Page() {
  await connection();
  const gate = await adminSession();
  if (!gate.ok) return null;
  const { pending, accepted, closed } = await listShopInvitations(gate.ctx);
  const none = !pending.length && !accepted.length && !closed.length;
  return (
    <div className="grid gap-8 md:gap-10">
      <PageHeader
        title="Invitaciones"
        lead="Para abrir un taller. Cada una sirve 14 días, una sola vez y solo con su correo."
        aside={
          <Button asChild size="lg" className="w-full md:w-auto">
            <Link href="/admin/invitar">Invitar</Link>
          </Button>
        }
      />
      {none ? (
        <Empty icon={EnvelopeSimple}>
          Todavía no hay invitaciones. Invite desde una solicitud o con
          «Invitar».
        </Empty>
      ) : (
        <Lists pending={pending} accepted={accepted} closed={closed} />
      )}
    </div>
  );
}

// The three lists, with the newest invitations up to the page's cap.
function Lists({
  pending,
  accepted,
  closed,
}: Awaited<ReturnType<typeof listShopInvitations>>) {
  const capped =
    pending.length + accepted.length + closed.length >= ADMIN_LISTS.invitations;
  return (
    <>
      {capped && (
        <Notice>
          Se muestran las {ADMIN_LISTS.invitations} invitaciones más recientes.
        </Notice>
      )}
      <Section id="pendientes" title="Pendientes" empty="Ninguna pendiente.">
        {pending.map((i) => (
          <PendingRow
            key={i.id}
            formToken={newFormToken()}
            invitationId={i.id}
            shopName={i.shopName}
            personName={named(i)}
            email={i.email}
            detail={`Enviada el ${day(i.emailAt ?? i.createdAt)} · vence el ${day(i.expiresAt)}`}
            failed={i.emailStatus === "failed"}
          />
        ))}
      </Section>
      <Section
        id="aceptadas"
        title="Aceptadas"
        empty="Ninguna aceptada todavía."
      >
        {accepted.map((i) => (
          <li key={i.id} id={`invitacion-${i.id}`} className={rowClass(GRID)}>
            <Who shopName={i.shopName} personName={named(i)} />
            <div className="min-w-0 text-app-label">
              <p>
                <Email address={i.email} />
              </p>
              <p className="text-ink-muted">
                Abrió el taller el {day(i.usedAt!)}
              </p>
            </div>
            <div className="lg:justify-self-end">
              <Badge tone="ok" size="sm" tail={false} icon={CheckCircle}>
                Taller abierto
              </Badge>
            </div>
          </li>
        ))}
      </Section>
      <Section
        id="cerradas"
        title="Vencidas o anuladas"
        empty="Ninguna vencida ni anulada."
      >
        {closed.map((i) => (
          <li key={i.id} id={`invitacion-${i.id}`} className={rowClass(GRID)}>
            <Who shopName={i.shopName} personName={named(i)} />
            <div className="min-w-0 text-app-label">
              <p>
                <Email address={i.email} />
              </p>
              <p className="text-ink-muted">
                {i.revokedAt
                  ? `Anulada el ${day(i.revokedAt)}`
                  : `Venció el ${day(i.expiresAt)}`}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 lg:justify-end">
              {i.revokedAt ? (
                <Badge tone="plain" size="sm" tail={false} icon={Prohibit}>
                  Anulada
                </Badge>
              ) : (
                <Badge tone="wait" size="sm" tail={false} icon={HourglassLow}>
                  Vencida
                </Badge>
              )}
              <div className={`${actionsClass} max-sm:w-full sm:ml-auto`}>
                <Button asChild variant="outline" size="sm">
                  <Link href={`/admin/invitar?de=${i.id}`}>
                    Invitar de nuevo
                  </Link>
                </Button>
              </div>
            </div>
          </li>
        ))}
      </Section>
    </>
  );
}
