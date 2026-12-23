import type { Metadata } from "next";
import { connection } from "next/server";
import { CustomerNotice } from "@/components/domain/customer-notice";
import { ShopShown } from "@/components/session-guard";
import { PageHeader } from "@/components/ui/page-header";
import { brand } from "@/lib/brand";
import { requireShopSession } from "@/server/auth/session";
import { shopDetails } from "@/server/modules/shops/admin";

export const metadata: Metadata = {
  title: "Aviso de privacidad",
  robots: { index: false },
};
export const instant = false;

// What the shop tells its customers (docs/f2.md, R14, F2-K), to show at the counter: every role's, since it holds no one's data.
export default async function Page() {
  await connection();
  const { ctx } = await requireShopSession();
  const shop = await shopDetails(ctx);
  return (
    <div className="grid gap-8">
      <ShopShown shopId={ctx.shopId} />
      <PageHeader
        back={{ href: "/app/ajustes", label: "Ajustes" }}
        title="Aviso de privacidad"
        lead={`Lo que ${shop.name} le dice a cada cliente sobre sus datos. El texto es de ${brand.name}, con el nombre y el teléfono del taller.`}
      />
      <div className="max-w-4xl">
        <CustomerNotice shop={shop} />
      </div>
    </div>
  );
}
