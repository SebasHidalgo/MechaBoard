import { type NextRequest, NextResponse } from "next/server";
import { currentUser, destinationAfterSignIn } from "@/server/auth/session";
import { supabaseServer } from "@/server/auth/supabase";
import { ensureProfile, profileExists } from "@/server/db/identity";

// Google (OAuth, PKCE) lands here with a one-time code.
export async function GET(request: NextRequest) {
  const url = request.nextUrl;
  const code = url.searchParams.get("code");
  // Relative Location: NextRequest renames 127.0.0.1 to localhost, where the cookies don't exist.
  const to = (path: string) =>
    new NextResponse(null, { status: 307, headers: { Location: path } });
  const fail = to("/entrar?error=google");
  if (!code) return fail;
  const supabase = await supabaseServer();
  const { error } = await supabase.auth.exchangeCodeForSession(code);
  if (error) return fail;
  const user = await currentUser();
  if (!user) return fail;
  // Google gives the name; the profile is created on the first sign-in.
  if (user.name && !(await profileExists(user.id)))
    await ensureProfile(user.id, user.name, null, user.email ?? null);
  const path = await destinationAfterSignIn(
    user,
    url.searchParams.get("next") ?? undefined,
  );
  // A path from destinationAfterSignIn is always same-origin.
  return to(path);
}
