import type { Metadata } from "next";
import { connection } from "next/server";
import { roleLabel } from "@/shared/roles";
import { requireShopSession } from "@/server/auth/session";
import { profileOf } from "@/server/modules/people/profile";
import { ProfileForm } from "./ProfileForm";

export const metadata: Metadata = {
  title: "Mi perfil",
  robots: { index: false },
};
export const instant = false;

// The person's own data: name, phone and how their role reads, in their own words.
export default async function Page({ searchParams }: PageProps<"/app/perfil">) {
  await connection();
  const { guardado } = await searchParams;
  const { ctx } = await requireShopSession();
  const me = await profileOf(ctx.profileId);
  return (
    <div className="mx-auto grid max-w-md gap-6">
      <header>
        <p className="text-app-label font-bold tracking-[0.14em] text-ink-muted uppercase">
          Su cuenta
        </p>
        <h1 className="mt-1 font-display text-app-hero font-black font-stretch-88%">
          Mi perfil
        </h1>
      </header>
      <ProfileForm
        saved={guardado === "1"}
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
