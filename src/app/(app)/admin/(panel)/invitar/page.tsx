import type { Metadata } from "next";
import Link from "next/link";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { KeptForm } from "@/components/kept-form";
import { ActionForm } from "@/components/ui/action-form";
import { Button } from "@/components/ui/button";
import { Email } from "@/components/ui/email";
import { Notice } from "@/components/ui/notice";
import { PageHeader } from "@/components/ui/page-header";
import { brand } from "@/lib/brand";
import { cn } from "@/lib/utils";
import { carriedAnswer } from "@/server/actions/carry";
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
import { HowItWorks } from "@/components/ui/how-it-works";
import { day } from "../parts";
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
  const answer = await carriedAnswer(q);
  // The same variant again: what the form was opened from.
  const here = (key: string) => {
    const v = one(q[key]);
    return v ? `/admin/invitar?${key}=${encodeURIComponent(v)}` : null;
  };
  const owner = gate.user.id;

  if (one(q.revisar) && draft)
    return (
      <Layout
        back={{ href: "/admin/invitaciones", label: "Invitaciones" }}
        title="¿La manda a este correo?"
        lead="Nada sale hasta que usted la mande."
        step={2}
      >
        <Card title="Revise antes de mandarla">
          <div>
            <p className="text-app-meta font-bold tracking-[0.12em] text-ink-muted uppercase">
              Correo
            </p>
            <p className="mt-1 font-display text-app-figure leading-tight font-extrabold">
              <Email address={draft.email} />
            </p>
          </div>
          <dl className="grid gap-4 border-y-2 border-border-subtle py-4 text-app-label sm:grid-cols-2">
            {draft.kind === "new_person" && (
              <div className="min-w-0">
                <dt className="text-ink-muted">Para</dt>
                <dd className="font-bold break-words">{draft.personName}</dd>
              </div>
            )}
            <div className="min-w-0">
              <dt className="text-ink-muted">
                {draft.kind === "new_person" ? "Taller" : "Taller nuevo"}
              </dt>
              <dd className="font-bold break-words">{draft.shopName}</dd>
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
          <ActionForm
            action={sendInvitation}
            answer={answer}
            className="grid gap-3 sm:grid-cols-2"
          >
            <input type="hidden" name="formToken" value={newFormToken()} />
            <input type="hidden" name="draft" value={draftKey(kept)} />
            <Button type="submit" size="lg" className="w-full">
              Mandarla
            </Button>
            <Button asChild variant="outline" size="lg" className="w-full">
              <Link href="/admin/invitar?corregir=1">Corregir</Link>
            </Button>
          </ActionForm>
        </Card>
      </Layout>
    );

  if (one(q.taller)) {
    const shop = await shopToInviteFrom(gate.ctx, one(q.taller)!);
    return (
      <Layout
        back={{ href: "/admin/talleres", label: "Talleres" }}
        title="Invitarle a otro taller"
        lead="Para una cuenta que ya existe: solo el nombre del taller nuevo."
        step={shop?.ownerEmails.length ? 1 : undefined}
      >
        {shop?.ownerEmails.length ? (
          <Card title="La invitación">
            <Notice>
              {shop.ownerEmails.length > 1 ? "Los dueños" : "El dueño"} de{" "}
              {shop.name} ya {shop.ownerEmails.length > 1 ? "tienen" : "tiene"}{" "}
              cuenta. El taller nuevo queda aparte, con su propio equipo.
            </Notice>
            <KeptForm owner={owner} answer={answer}>
              <InviteForm
                initial={{ ...EMPTY, kind: "existing_account" }}
                owners={shop.ownerEmails}
                page={here("taller")!}
              />
            </KeptForm>
          </Card>
        ) : (
          <Notice tone="warning">
            No encontramos ese taller, o no tiene dueño con correo. Vuelva a{" "}
            <Link href="/admin/talleres" className="font-bold underline">
              Talleres
            </Link>
            .
          </Notice>
        )}
      </Layout>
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
    <Layout
      back={
        request
          ? { href: "/admin", label: "Solicitudes" }
          : { href: "/admin/invitaciones", label: "Invitaciones" }
      }
      title="Invitar a abrir un taller"
      lead="Para una persona nueva, o para alguien que ya tiene cuenta y abre otro taller."
      step={1}
    >
      <Card title="La invitación">
        {request && !one(q.corregir) && (
          <Notice>
            Desde la solicitud de {request.name} ({day(request.createdAt)}). Los
            nombres vienen de ella; el correo, escríbalo usted.
          </Notice>
        )}
        {earlier && !request && !one(q.corregir) && (
          <Notice>
            Con los datos de la invitación anterior. Revíselos antes de seguir:
            la nueva tiene su propio enlace.
          </Notice>
        )}
        <KeptForm owner={owner} answer={answer}>
          <InviteForm
            initial={initial}
            page={
              here("corregir") ??
              here("solicitud") ??
              here("de") ??
              "/admin/invitar"
            }
          />
        </KeptForm>
      </Card>
    </Layout>
  );
}

// The head, the two steps, the card on the left and how it works beside it (under it on phones).
function Layout({
  back,
  title,
  lead,
  step,
  children,
}: {
  back: { href: string; label: string };
  title: string;
  lead: string;
  step?: 1 | 2;
  children: React.ReactNode;
}) {
  return (
    <div className="grid gap-8 md:gap-10">
      <PageHeader
        back={back}
        title={title}
        lead={lead}
        aside={step && <Steps step={step} />}
      />
      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_21rem]">
        <div className="min-w-0">{children}</div>
        <HowItWorks
          lines={[
            "Sirve 14 días, una sola vez y solo con el correo que usted escriba.",
            "Antes de mandarla, la revisa: nada sale sin su «Mandarla».",
            "A su propio correo le llega un aviso de cada invitación que sale de esta cuenta.",
          ]}
        />
      </div>
    </div>
  );
}

function Steps({ step }: { step: 1 | 2 }) {
  return (
    <ol aria-label="Pasos" className="flex items-center gap-2">
      {["Escribirla", "Revisarla y mandarla"].map((label, i) => {
        const current = i + 1 === step;
        const done = i + 1 < step;
        return (
          <li
            key={label}
            aria-current={current ? "step" : undefined}
            className="flex items-center gap-2"
          >
            {i > 0 && (
              <span aria-hidden="true" className="h-0.5 w-5 bg-border-strong" />
            )}
            <span
              aria-hidden="true"
              className={cn(
                "grid size-7 place-items-center rounded-pill border-2 border-border-strong numeric text-app-label font-bold",
                current
                  ? "bg-accent text-accent-ink"
                  : done
                    ? "bg-surface-inverse text-ink-inverse"
                    : "bg-surface-paper",
              )}
            >
              {i + 1}
            </span>
            <span
              className={cn(
                "text-app-label font-bold",
                !current && "text-ink-muted max-sm:sr-only",
              )}
            >
              {label}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

// A white card with an ink head, as Equipo's «Invitar a alguien».
function Card({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section
      aria-labelledby="card-title"
      className="overflow-hidden rounded-panel border-2 border-border-strong bg-surface-raised"
    >
      <div className="surface-inverse bg-surface-inverse px-5 py-4 sm:px-6">
        <h2
          id="card-title"
          className="font-display text-app-title font-extrabold text-ink-inverse"
        >
          {title}
        </h2>
      </div>
      <div className="grid gap-5 p-5 sm:p-6">{children}</div>
    </section>
  );
}
