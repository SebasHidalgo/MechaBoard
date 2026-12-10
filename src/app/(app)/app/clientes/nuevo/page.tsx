import type { Metadata } from "next";
import { connection } from "next/server";
import { KeptForm } from "@/components/kept-form";
import { HowItWorks } from "@/components/ui/how-it-works";
import { PageHeader } from "@/components/ui/page-header";
import { ShopShown } from "@/components/session-guard";
import { LIMITS } from "@/lib/customers";
import { requireShopSession } from "@/server/auth/session";
import { carriedAnswer } from "@/server/actions/carry";
import { newFormToken } from "@/server/actions/once";
import { can } from "@/shared/permissions";
import { CustomerForm, type CustomerValues } from "../CustomerForm";
import { NoAccess } from "../NoAccess";
import { HOW } from "../how";
import { KindLead } from "../KindLead";

export const metadata: Metadata = {
  title: "Nuevo cliente",
  robots: { index: false },
};
export const instant = false;

const EMPTY: CustomerValues = {
  kind: "person",
  name: "",
  phone: "",
  hasWhatsapp: "",
  email: "",
  idType: "",
  idNumber: "",
  companyId: "",
  contactName: "",
  contactPhone: "",
  notes: "",
};

// What the search did not find starts the form: digits are a phone, anything else a name.
function fromSearch(typed: string): CustomerValues {
  const t = typed.trim().slice(0, LIMITS.name);
  if (!t) return EMPTY;
  return /^[+\d\s().-]+$/.test(t) && /\d{3}/.test(t.replace(/\D/g, ""))
    ? { ...EMPTY, phone: t }
    : { ...EMPTY, name: t };
}

export default async function Page({
  searchParams,
}: PageProps<"/app/clientes/nuevo">) {
  await connection();
  const { ctx } = await requireShopSession();
  if (!can(ctx.role, { action: "editCustomers" }))
    return (
      <NoAccess title="Nuevo cliente">
        <ShopShown shopId={ctx.shopId} />
      </NoAccess>
    );
  const params = await searchParams;
  const answer = await carriedAnswer(params);
  const typed = typeof params.buscado === "string" ? params.buscado : "";
  return (
    <div className="group/page grid gap-8 md:gap-10">
      <ShopShown shopId={ctx.shopId} />
      <PageHeader
        back={{ href: "/app/clientes", label: "Clientes" }}
        title="Nuevo cliente"
        lead={<KindLead />}
      />
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-10">
        <div className="rounded-panel border-2 border-border-strong bg-surface-raised p-4 sm:p-6 lg:p-8">
          <KeptForm owner={`${ctx.profileId}:${ctx.shopId}`} answer={answer}>
            <CustomerForm
              shopId={ctx.shopId}
              formToken={newFormToken()}
              initial={answer ? EMPTY : fromSearch(typed)}
              keptId={null}
              cancelHref="/app/clientes"
            />
          </KeptForm>
        </div>
        <HowItWorks lines={HOW} />
      </div>
    </div>
  );
}
