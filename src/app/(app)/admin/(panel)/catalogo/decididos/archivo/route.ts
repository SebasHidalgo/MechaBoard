import { connection } from "next/server";
import { adminSession } from "@/server/modules/admin/access";
import { decisionsFile } from "@/server/modules/admin/catalog";

// «Descargar lo decidido» (docs/f2.md, "The catalog"): the admin's alone; anyone else finds nothing here.
export async function GET() {
  await connection();
  const gate = await adminSession();
  if (!gate.ok)
    return new Response(null, {
      status: 404,
      headers: { "cache-control": "no-store" },
    });
  const file = await decisionsFile(gate.ctx);
  return new Response(`${JSON.stringify(file, null, 2)}\n`, {
    headers: {
      "content-type": "application/json",
      "content-disposition": 'attachment; filename="decisions.json"',
      "cache-control": "private, no-store",
    },
  });
}
