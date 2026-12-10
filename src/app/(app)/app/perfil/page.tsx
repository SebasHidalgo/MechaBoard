import type { Metadata } from "next";
import { connection } from "next/server";
import { KeptForm } from "@/components/kept-form";
import { Email } from "@/components/ui/email";
import { PageHeader } from "@/components/ui/page-header";
import { initials } from "@/lib/initials";
import { roleLabel } from "@/shared/roles";
import { requireShopSession } from "@/server/auth/session";
import { carriedAnswer } from "@/server/actions/carry";
import { profileOf } from "@/server/modules/people/profile";
import { ProfileForm } from "./ProfileForm";
import { ShopShown } from "@/components/session-guard";

export const metadata: Metadata = {
  title: "Mi perfil",
  robots: { index: false },
};
export const instant = false;

// The person's own data: name, phone and how their role reads, in their own words; their card beside it.
export default async function Page({ searchParams }: PageProps<"/app/perfil">) {
  await connection();
  const { ctx, person, active } = await requireShopSession();
  const answer = await carriedAnswer(await searchParams);
  const me = await profileOf(ctx.profileId);
  const name = me?.name || person.name;
  return (
    <div className="grid gap-8 md:gap-10">
      <ShopShown shopId={ctx.shopId} />
      <PageHeader back={{ href: "/app", label: "Inicio" }} title="Mi perfil" />
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-10">
        <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-4 rounded-panel border-2 border-border-strong bg-surface-paper p-4 sm:p-5 lg:col-start-2 lg:row-start-1 lg:grid-cols-1 lg:justify-items-center lg:p-6 lg:text-center">
          <span
            aria-hidden="true"
            className="grid size-16 place-items-center rounded-full bg-surface-inverse font-display text-app-title font-extrabold text-ink-inverse lg:size-24 lg:text-app-hero"
          >
            {initials(name)}
          </span>
          <div className="grid min-w-0 gap-1">
            <p className="font-display text-app-title font-extrabold break-words">
              {name}
            </p>
            {person.email && (
              <p className="text-app-label text-ink-muted">
                <Email address={person.email} />
              </p>
            )}
            <p className="text-app-label font-semibold break-words">
              {active.shopName}
            </p>
          </div>
        </div>
        <div className="rounded-panel border-2 border-border-strong bg-surface-raised p-4 sm:p-6 lg:col-start-1 lg:row-start-1 lg:p-8">
          <KeptForm owner={ctx.profileId} answer={answer}>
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
          </KeptForm>
        </div>
      </div>
    </div>
  );
}
