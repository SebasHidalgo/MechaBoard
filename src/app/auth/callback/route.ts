import { type NextRequest, NextResponse } from "next/server";
import { currentUser, destinationAfterSignIn } from "@/server/auth/session";
import { supabaseServer } from "@/server/auth/supabase";
import { ensureProfile, profileExists } from "@/server/db/identity";

// Google (OAuth, PKCE) lands here with a one-time code.
export async function GET(request: NextRequest) {
  const url = request.nextUrl;
  const code = url.searchParams.get("code");
  const fail = NextResponse.redirect(new URL("/entrar?error=google", url));
  if (!code) return fail;
  const supabase = await supabaseServer();
  const { error } = await supabase.auth.exchangeCodeForSession(code);
  if (error) return fail;
  const user = await currentUser();
  if (!user) return fail;
  // Google gives the name; the profile is created on the first sign-in.
  if (user.name && !(await profileExists(user.id)))
    await ensureProfile(user.id, user.name);
  const to = await destinationAfterSignIn(
    user,
    url.searchParams.get("next") ?? undefined,
  );
  // A path from destinationAfterSignIn is always same-origin.
  return NextResponse.redirect(new URL(to, url));
}
