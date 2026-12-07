import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { newFormToken } from "@/server/actions/once";
import { adminSession } from "@/server/modules/admin/access";
import {
  type AdminInvitation,
  listShopInvitations,
} from "@/server/modules/admin/invitations";
import { Chip, PageHead, day, listClass } from "../parts";
import { PendingRow } from "./PendingRow";

export const metadata: Metadata = {
  title: "Invitaciones",
};

export const instant = false;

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
      <h2 id={id} className="font-display text-app-title font-extrabold">
        {title}
      </h2>
      {children.length ? (
        <ul aria-labelledby={id} className={listClass}>
          {children}
        </ul>
      ) : (
        <p className="text-app-label text-ink-muted">{empty}</p>
      )}
    </section>
  );
}

// An existing account's invitation names no one: the account has its own name.
const named = (i: AdminInvitation) =>
  i.personName ?? "Cuenta existente: otro taller";

const who = (i: AdminInvitation) => (
  <div className="min-w-0">
    <p className="truncate font-bold">{i.shopName}</p>
    <p className="truncate text-app-label text-ink-muted">{named(i)}</p>
  </div>
);

// Every invitation to open a shop, by what became of it (R11).
export default async function Page() {
  await connection();
  const gate = await adminSession();
  if (!gate.ok) return null;
  const { pending, accepted, closed } = await listShopInvitations(gate.ctx);
  return (
    <>
      <PageHead
        title="Invitaciones"
        lead="Para abrir un taller. Cada una sirve 14 días, una sola vez y solo con su correo."
        action={
          <Button asChild>
            <Link href="/admin/invitar">Invitar</Link>
          </Button>
        }
      />
      <div className="grid gap-8">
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
            <li
              key={i.id}
              className="grid gap-3 p-4 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1.6fr)_auto] lg:items-center lg:gap-6"
            >
              {who(i)}
              <div className="min-w-0 text-app-label">
                <p className="break-all">{i.email}</p>
                <p className="text-ink-muted">
                  Abrió el taller el {day(i.usedAt!)}
                </p>
              </div>
              <div>
                <Chip tone="success">Taller abierto</Chip>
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
            <li
              key={i.id}
              className="grid gap-3 p-4 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1.6fr)_auto] lg:items-center lg:gap-6"
            >
              {who(i)}
              <div className="min-w-0 text-app-label">
                <p className="break-all">{i.email}</p>
                <p className="text-ink-muted">
                  {i.revokedAt
                    ? `Anulada el ${day(i.revokedAt)}`
                    : `Venció el ${day(i.expiresAt)}`}
                </p>
              </div>
              <Button
                asChild
                variant="outline"
                size="sm"
                className="max-lg:w-full"
              >
                <Link href={`/admin/invitar?de=${i.id}`}>Invitar de nuevo</Link>
              </Button>
            </li>
          ))}
        </Section>
      </div>
      {!pending.length && !accepted.length && !closed.length && (
        <Notice className="mt-6">
          Todavía no hay invitaciones. Invite desde una solicitud o con
          «Invitar».
        </Notice>
      )}
    </>
  );
}
