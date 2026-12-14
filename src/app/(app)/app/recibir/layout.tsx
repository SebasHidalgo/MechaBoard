import { connection } from "next/server";
import { shopSession } from "@/server/auth/session";
import { receivers } from "@/server/modules/receptions/receptions";
import { can } from "@/shared/permissions";
import { liveSince } from "@/shared/live";
import { ReceptionLive } from "./ReceptionLive";

// Recibir's steps share one live channel (F2-F2, F2-F4): moving between them keeps who else is there.
export default async function Layout({
  children,
}: LayoutProps<"/app/recibir">) {
  await connection();
  const since = liveSince();
  const found = await shopSession();
  if (!found.ok || !can(found.session.ctx.role, { action: "receiveVehicles" }))
    return children;
  const { ctx } = found.session;
  return (
    <ReceptionLive
      shopId={ctx.shopId}
      person={ctx.profileId}
      since={since}
      people={await receivers(ctx)}
    >
      {children}
    </ReceptionLive>
  );
}
