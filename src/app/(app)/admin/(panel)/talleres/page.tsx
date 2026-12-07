import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { adminSession } from "@/server/modules/admin/access";
import { listShops } from "@/server/modules/admin/invitations";
import { PageHead, date, listClass } from "../parts";

export const metadata: Metadata = {
  title: "Talleres",
};

export const instant = false;

// The shops on the platform: name, owner and date; nothing from inside them (R11).
export default async function Page() {
  await connection();
  const gate = await adminSession();
  if (!gate.ok) return null;
  const shops = await listShops(gate.ctx);
  return (
    <>
      <PageHead
        title="Talleres"
        lead="Nombre, dueño y fecha. Lo de adentro de cada taller no se ve desde aquí."
      />
      {shops.length ? (
        <ul className={listClass}>
          {shops.map((s) => (
            <li
              key={s.id}
              className="grid gap-1 p-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_auto_auto] lg:items-center lg:gap-6"
            >
              <p className="truncate font-bold">{s.name}</p>
              <p className="min-w-0 text-app-label break-all">
                <span className="text-ink-muted">
                  {s.ownerEmails.length > 1 ? "Dueños: " : "Dueño: "}
                </span>
                {s.ownerEmails.join(", ") || "sin correo"}
              </p>
              <p className="text-app-label text-ink-muted lg:text-right">
                Abierto el {date(s.createdAt)}
              </p>
              {s.ownerEmails.length > 0 && (
                <Button
                  asChild
                  variant="outline"
                  size="sm"
                  className="mt-2 max-lg:w-full lg:mt-0"
                >
                  <Link href={`/admin/invitar?taller=${s.id}`}>
                    Invitarle a otro taller
                  </Link>
                </Button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <Notice>Todavía no hay talleres.</Notice>
      )}
    </>
  );
}
