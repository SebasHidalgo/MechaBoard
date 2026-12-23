import type { Metadata } from "next";
import { connection } from "next/server";
import { KeptForm } from "@/components/kept-form";
import { LiveRefresh } from "@/components/live/live";
import { HowItWorks } from "@/components/ui/how-it-works";
import { Notice } from "@/components/ui/notice";
import { PageHeader } from "@/components/ui/page-header";
import { ShopShown } from "@/components/session-guard";
import {
  ID_TYPE_LABEL,
  idMasked,
  idShown,
  phoneShown,
} from "@/lib/customer-display";
import { carriedAnswer } from "@/server/actions/carry";
import { requireShopSession } from "@/server/auth/session";
import { customerById } from "@/server/modules/customers/customers";
import { liveSince, topics } from "@/shared/live";
import { can } from "@/shared/permissions";
import { CustomerForm, type CustomerValues } from "../../CustomerForm";
import { HOW } from "../../how";
import { NoAccess } from "../../NoAccess";
import { NotFoundHere } from "@/components/page-answers";

export const metadata: Metadata = {
  title: "Editar cliente",
  robots: { index: false },
};
export const instant = false;

// The whole form as saved; reception keeps the identification it sees only the end of (docs/f2.md, F2-B).
export default async function Page({
  params,
  searchParams,
}: PageProps<"/app/clientes/[id]/editar">) {
  await connection();
  const since = liveSince();
  const { ctx } = await requireShopSession();
  if (!can(ctx.role, { action: "editCustomers" }))
    return (
      <NoAccess title="Editar cliente">
        <ShopShown shopId={ctx.shopId} />
      </NoAccess>
    );
  const { id } = await params;
  const c = await customerById(ctx, id);
  if (!c) return <NotFoundHere />;
  const back = { href: `/app/clientes/${c.id}`, label: "Cliente" };
  if (c.erasedAt || !c.contacts)
    return (
      <div className="grid gap-8 md:gap-10">
        <ShopShown shopId={ctx.shopId} />
        <PageHeader back={back} title="Editar cliente" lead={c.name} />
        <Notice title="Este cliente fue borrado" className="max-w-2xl">
          Sus datos personales ya no están, así que no hay nada que editar.
        </Notice>
      </div>
    );
  const k = c.contacts;
  const full = k.idType && k.idNumber ? idShown(k.idType, k.idNumber) : "";
  const keptId =
    k.idType && !k.idNumber
      ? `${ID_TYPE_LABEL[k.idType]} ${idMasked(k.idLast4)}`
      : null;
  const company = c.kind === "company";
  const initial: CustomerValues = {
    kind: c.kind,
    name: c.name ?? "",
    phone: phoneShown(k.phone),
    landlineWhatsapp: c.landlineWhatsapp ? "on" : "",
    email: k.email ?? "",
    idType: !company && full ? (k.idType ?? "") : "",
    idNumber: !company ? full : "",
    companyId: company ? full : "",
    contactName: k.contactName ?? "",
    contactPhone: k.contactPhone ? phoneShown(k.contactPhone) : "",
    notes: k.notes ?? "",
  };
  const answer = await carriedAnswer(await searchParams);
  return (
    <div className="grid gap-8 md:gap-10">
      <ShopShown shopId={ctx.shopId} />
      {/* Saved by another: the form says so (docs/forms.md); erased, it goes, whatever was typed in it (F2-K). */}
      <LiveRefresh
        topic={topics.customers(ctx.shopId)}
        since={since}
        ids={[c.id]}
      />
      <PageHeader back={back} title="Editar cliente" lead={c.name} />
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-10">
        <div className="rounded-panel border-2 border-border-strong bg-surface-raised p-4 sm:p-6 lg:p-8">
          <KeptForm
            owner={`${ctx.profileId}:${ctx.shopId}`}
            answer={answer}
            saved={{ ...initial, keptId }}
          >
            <CustomerForm
              shopId={ctx.shopId}
              customerId={c.id}
              initial={initial}
              keptId={keptId}
              saved={{
                revision: c.revision,
                by: c.updatedBy,
                me: ctx.profileId,
              }}
              cancelHref={back.href}
            />
          </KeptForm>
        </div>
        <HowItWorks lines={HOW} />
      </div>
    </div>
  );
}
