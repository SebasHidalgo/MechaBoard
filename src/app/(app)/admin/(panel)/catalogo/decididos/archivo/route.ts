import { connection } from "next/server";
import { adminSession } from "@/server/modules/admin/access";
import { decisionsFile } from "@/server/modules/admin/catalog";

// «Descargar lo decidido» (docs/f2.md, "The catalog"): the admin's alone; anyone else finds nothing here, nor does the admin when nothing waits.
export async function GET() {
  await connection();
  const gate = await adminSession();
  const file = gate.ok ? await decisionsFile(gate.ctx) : null;
  if (!file)
    return new Response(null, {
      status: 404,
      headers: { "cache-control": "no-store" },
    });
  return new Response(`${JSON.stringify(file, null, 2)}\n`, {
    headers: {
      "content-type": "application/json",
      // Named by its last answer: each deploy keeps its own beside the others (tools/catalog/curated/decisions).
      "content-disposition": `attachment; filename="decisions-${file.upto.slice(0, 8)}.json"`,
      "cache-control": "private, no-store",
    },
  });
}
