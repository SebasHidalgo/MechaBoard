import { NextResponse } from "next/server";
import { supabaseServer } from "@/server/auth/supabase";

const NO_STORE = { "Cache-Control": "no-store, private" };

// The session's own token for Realtime (docs/realtime.md): the proxy refreshed it; the browser never runs Supabase Auth.
export async function GET() {
  const supabase = await supabaseServer();
  // The token handed out is the one getClaims verifies: getSession() alone is never trusted on the server.
  const { data: found } = await supabase.auth.getSession();
  const token = found.session?.access_token;
  const { data } = token
    ? await supabase.auth.getClaims(token)
    : { data: null };
  if (!token || !data?.claims?.sub)
    return NextResponse.json({}, { status: 401, headers: NO_STORE });
  return NextResponse.json(
    { token, expiresAt: data.claims.exp ?? null, now: Date.now() },
    { headers: NO_STORE },
  );
}
