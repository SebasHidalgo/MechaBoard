import type { Metadata } from "next";
import { BackLink } from "@/components/ui/back-link";
import { connection } from "next/server";
import { roleLabel } from "@/shared/roles";
import { requireShopSession } from "@/server/auth/session";
import { profileOf } from "@/server/modules/people/profile";
import { ProfileForm } from "./ProfileForm";
import { ShopShown } from "@/components/session-guard";

export const metadata: Metadata = {
  title: "Mi perfil",
  robots: { index: false },
};
export const instant = false;

// The person's own data: name, phone and how their role reads, in their own words.
export default async function Page() {
  await connection();
  const { ctx } = await requireShopSession();
  const me = await profileOf(ctx.profileId);
  return (
    <div className="mx-auto grid max-w-md gap-6">
      <ShopShown shopId={ctx.shopId} />
      <header>
        <BackLink href="/app">Inicio</BackLink>
        <h1 className="mt-3 font-display text-app-hero font-black font-stretch-88%">
          Mi perfil
        </h1>
      </header>
      <ProfileForm
        initial={{
          name: me?.name ?? "",
          phone: me?.phone ?? "",
          roleForm: me?.roleForm ?? "",
        }}
        // Recepción has one form: nothing to choose.
        options={
          ctx.role === "reception"
            ? null
            : [
                roleLabel(ctx.role, "masculine"),
                roleLabel(ctx.role, "feminine"),
              ]
        }
        roleLabel={roleLabel(ctx.role)}
      />
    </div>
  );
}
