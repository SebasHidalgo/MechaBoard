import type { Metadata } from "next";
import { Storefront } from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";
import { connection } from "next/server";
import { Button } from "@/components/ui/button";
import { Email } from "@/components/ui/email";
import { PageHeader } from "@/components/ui/page-header";
import { adminSession } from "@/server/modules/admin/access";
import { ADMIN_LISTS, listShops } from "@/server/modules/admin/invitations";
import { Empty, Facts, Table, actionsClass, date, rowClass } from "../parts";

export const metadata: Metadata = {
  title: "Talleres",
};

export const instant = false;

const GRID = "lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1.6fr)_7rem_12rem]";

// The shops on the platform: name, owner and date; nothing from inside them (R11).
export default async function Page() {
  await connection();
  const gate = await adminSession();
  if (!gate.ok) return null;
  const shops = await listShops(gate.ctx);
  return (
    <div className="grid gap-8 md:gap-10">
      <PageHeader
        title="Talleres"
        lead="Nombre, dueño y fecha. Lo de adentro de cada taller no se ve desde aquí."
        aside={
          <Facts
            items={[
              {
                value: shops.length,
                label: shops.length === 1 ? "taller" : "talleres",
                cap: ADMIN_LISTS.shops,
              },
            ]}
          />
        }
      />
      {shops.length ? (
        <Table
          label="Talleres"
          heads={["Taller", "Dueño", "Abierto", ""]}
          grid={GRID}
        >
          {shops.map((s) => (
            <li key={s.id} id={`taller-${s.id}`} className={rowClass(GRID)}>
              <p className="font-bold break-words">{s.name}</p>
              <div className="min-w-0 text-app-label">
                <span className="text-ink-muted lg:sr-only">
                  {s.ownerEmails.length > 1 ? "Dueños: " : "Dueño: "}
                </span>
                {s.ownerEmails.length ? (
                  s.ownerEmails.map((e, n) => (
                    <span key={e} className="lg:block">
                      {n > 0 && <span className="lg:hidden">, </span>}
                      <Email address={e} />
                    </span>
                  ))
                ) : (
                  <span className="text-ink-muted">sin correo</span>
                )}
              </div>
              <p className="text-app-label text-ink-muted">
                <span className="lg:sr-only">Abierto el </span>
                <time dateTime={s.createdAt.toISOString()}>
                  {date(s.createdAt)}
                </time>
              </p>
              {s.ownerEmails.length > 0 && (
                <div className={actionsClass}>
                  <Button asChild variant="outline" size="sm">
                    <Link href={`/admin/invitar?taller=${s.id}`}>
                      Invitarle a otro taller
                    </Link>
                  </Button>
                </div>
              )}
            </li>
          ))}
        </Table>
      ) : (
        <Empty icon={Storefront}>Todavía no hay talleres.</Empty>
      )}
    </div>
  );
}
