import { NextResponse } from "next/server";
import { supabaseServer } from "@/server/auth/supabase";

const NO_STORE = { "Cache-Control": "no-store, private" };

// The session's own token for Realtime (docs/realtime.md): the proxy refreshed it; the browser never runs Supabase Auth.
export async function GET() {
  const supabase = await supabaseServer();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims?.sub)
    return NextResponse.json({}, { status: 401, headers: NO_STORE });
  const { data: found } = await supabase.auth.getSession();
  const session = found.session;
  if (!session || session.user.id !== data.claims.sub)
    return NextResponse.json({}, { status: 401, headers: NO_STORE });
  return NextResponse.json(
    {
      token: session.access_token,
      expiresAt: session.expires_at ?? null,
      now: Date.now(),
    },
    { headers: NO_STORE },
  );
}
