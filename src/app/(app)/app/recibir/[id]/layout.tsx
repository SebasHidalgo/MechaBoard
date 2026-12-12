import { connection } from "next/server";
import { shopSession } from "@/server/auth/session";
import { receivers } from "@/server/modules/receptions/receptions";
import { can } from "@/shared/permissions";
import { liveSince } from "@/shared/live";
import { ReceptionLive } from "../ReceptionLive";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// One reception's steps share one live channel (F2-F2): moving between steps keeps who else is there.
export default async function Layout({
  children,
  params,
}: LayoutProps<"/app/recibir/[id]">) {
  await connection();
  const since = liveSince();
  const found = await shopSession();
  const { id } = await params;
  if (
    !found.ok ||
    !UUID.test(id) ||
    !can(found.session.ctx.role, { action: "receiveVehicles" })
  )
    return children;
  const { ctx } = found.session;
  return (
    <ReceptionLive
      shopId={ctx.shopId}
      receptionId={id}
      person={ctx.profileId}
      since={since}
      people={await receivers(ctx)}
    >
      {children}
    </ReceptionLive>
  );
}
