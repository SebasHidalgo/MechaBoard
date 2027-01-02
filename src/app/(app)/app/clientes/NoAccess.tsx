import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { PageHeader } from "@/components/ui/page-header";
import { roleName } from "@/shared/roles";

// A mechanic has no Clientes (docs/f2.md, F2-D): a page's own state, said where the page would be. The page passes its ShopShown.
export function NoAccess({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="grid gap-8 md:gap-10">
      {children}
      <PageHeader back={{ href: "/app", label: "La pizarra" }} title={title} />
      <div className="grid max-w-2xl justify-items-start gap-5">
        <Notice
          title={`Clientes es para ${roleName("owner")}, ${roleName("admin")} y ${roleName("reception")}`}
        >
          Con el rol {roleName("mechanic")} usted ve cada vehículo desde su
          recepción, sin los datos de contacto de su dueño.
        </Notice>
        <Link
          href="/app"
          className={buttonVariants({
            variant: "ink",
            size: "lg",
            className: "w-full sm:w-auto",
          })}
        >
          Ir a la pizarra
        </Link>
      </div>
    </div>
  );
}
