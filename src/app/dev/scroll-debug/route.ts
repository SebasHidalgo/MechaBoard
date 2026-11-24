import { connection } from "next/server";
import { devRoutesEnabled } from "@/lib/dev-routes";

// The /?debug=scroll panel asks here first; the proxy also answers 404 when dev routes are off.
export async function GET() {
  await connection();
  return new Response(null, { status: devRoutesEnabled() ? 204 : 404 });
}
