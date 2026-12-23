import { connection, type NextRequest } from "next/server";
import { shopSession } from "@/server/auth/session";
import { customerExport } from "@/server/modules/customers/export";
import { can } from "@/shared/permissions";

// «Descargar sus datos» (docs/f2.md, R16, F2-K): the owner's alone; anyone else finds nothing here.

const NONE = { status: 404, headers: { "cache-control": "no-store" } };

export async function GET(
  _request: NextRequest,
  { params }: RouteContext<"/app/clientes/[id]/exportar">,
) {
  await connection();
  const s = await shopSession();
  if (!s.ok || !can(s.session.ctx.role, { action: "exportCustomer" }))
    return new Response(null, NONE);
  const zip = await customerExport(s.session.ctx, (await params).id);
  if (!zip) return new Response(null, NONE);
  return new Response(zip.body, {
    headers: {
      "content-type": "application/zip",
      "content-disposition": `attachment; filename="${zip.name}"`,
      "cache-control": "private, no-store",
    },
  });
}
