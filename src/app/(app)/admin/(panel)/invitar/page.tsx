import type { Metadata } from "next";
import Link from "next/link";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { ActionForm } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { brand } from "@/lib/brand";
import { newFormToken } from "@/server/actions/once";
import { adminSession } from "@/server/modules/admin/access";
import {
  invitationToRepeat,
  pilotRequest,
  shopToInviteFrom,
} from "@/server/modules/admin/invitations";
import { sendInvitation } from "../../actions";
import { DRAFT_COOKIE } from "@/server/auth/rules";
import { draftKey, readDraft } from "../../draft";
import { PageHead, day } from "../parts";
import { type Draft, InviteForm } from "./InviteForm";

export const metadata: Metadata = {
  title: "Invitar",
};

export const instant = false;

const EMPTY: Draft = {
  kind: "new_person",
  personName: "",
  shopName: "",
  email: "",
  pilotRequestId: null,
};
const one = (v: string | string[] | undefined) =>
  typeof v === "string" ? v : undefined;

// Writing an invitation to open a shop, from a request, from a closed one, or from nothing (R11).
export default async function Page({
  searchParams,
}: PageProps<"/admin/invitar">) {
  await connection();
  const gate = await adminSession();
  if (!gate.ok) return null;
  const q = await searchParams;
  const kept = (await cookies()).get(DRAFT_COOKIE)?.value;
  const draft = readDraft(kept);

  if (one(q.revisar) && draft)
    return (
      <div className="max-w-xl">
        <PageHead title="¿La manda a este correo?" />
        <div className="grid gap-5 rounded-panel border-2 border-border-strong bg-surface-raised p-5 sm:p-6">
          <div>
            <p className="text-app-label font-bold tracking-[0.12em] text-ink-muted uppercase">
              Correo
            </p>
            <p className="mt-1 font-display text-app-figure font-extrabold break-all">
              {draft.email}
            </p>
          </div>
          <dl className="grid gap-3 text-app-label sm:grid-cols-2">
            {draft.kind === "new_person" && (
              <div>
                <dt className="text-ink-muted">Para</dt>
                <dd className="font-bold">{draft.personName}</dd>
              </div>
            )}
            <div>
              <dt className="text-ink-muted">
                {draft.kind === "new_person" ? "Taller" : "Taller nuevo"}
              </dt>
              <dd className="font-bold">{draft.shopName}</dd>
            </div>
          </dl>
          {draft.kind === "existing_account" && (
            <Notice>
              Ese correo ya tiene cuenta en {brand.name}. La invitación es para
              abrir otro taller: no se le piden sus datos.
            </Notice>
          )}
          <Notice>
            Solo con este correo se puede abrir el taller. Revise cada letra:
            con otro, la invitación no sirve.
          </Notice>
          <ActionForm action={sendInvitation} className="grid gap-3">
            <input type="hidden" name="formToken" value={newFormToken()} />
            <input type="hidden" name="draft" value={draftKey(kept)} />
            <Button type="submit" size="lg" className="w-full">
              Mandarla
            </Button>
            <Button asChild variant="outline" size="lg" className="w-full">
              <Link href="/admin/invitar?corregir=1">Corregir</Link>
            </Button>
          </ActionForm>
        </div>
      </div>
    );

  if (one(q.taller)) {
    const shop = await shopToInviteFrom(gate.ctx, one(q.taller)!);
    return (
      <div className="max-w-xl">
        <PageHead title="Invitarle a otro taller" />
        {shop?.ownerEmails.length ? (
          <>
            <Notice className="mb-5">
              {shop.ownerEmails.length > 1 ? "Los dueños" : "El dueño"} de{" "}
              {shop.name} ya {shop.ownerEmails.length > 1 ? "tienen" : "tiene"}{" "}
              cuenta. El taller nuevo queda aparte, con su propio equipo.
            </Notice>
            <InviteForm
              initial={{ ...EMPTY, kind: "existing_account" }}
              owners={shop.ownerEmails}
            />
          </>
        ) : (
          <Notice tone="warning">
            No encontramos ese taller, o no tiene dueño con correo. Vuelva a{" "}
            <Link href="/admin/talleres" className="font-bold underline">
              Talleres
            </Link>
            .
          </Notice>
        )}
      </div>
    );
  }

  const [request, earlier] = await Promise.all([
    one(q.solicitud) ? pilotRequest(gate.ctx, one(q.solicitud)!) : null,
    one(q.de) ? invitationToRepeat(gate.ctx, one(q.de)!) : null,
  ]);
  const initial: Draft =
    one(q.corregir) && draft
      ? {
          ...draft,
          personName: draft.kind === "new_person" ? draft.personName : null,
          pilotRequestId: draft.pilotRequestId ?? null,
        }
      : request
        ? {
            ...EMPTY,
            personName: request.name,
            shopName: request.shop,
            pilotRequestId: request.id,
          }
        : (earlier ?? EMPTY);
  return (
    <div className="max-w-xl">
      <PageHead title="Invitar a abrir un taller" />
      {request && !one(q.corregir) && (
        <Notice className="mb-5">
          Desde la solicitud de {request.name} ({day(request.createdAt)}). Los
          nombres vienen de ella; el correo, escríbalo usted.
        </Notice>
      )}
      {earlier && !request && !one(q.corregir) && (
        <Notice className="mb-5">
          Con los datos de la invitación anterior. Revíselos antes de seguir: la
          nueva tiene su propio enlace.
        </Notice>
      )}
      <InviteForm initial={initial} />
    </div>
  );
}
