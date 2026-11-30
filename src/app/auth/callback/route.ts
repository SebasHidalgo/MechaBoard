import { type NextRequest, NextResponse } from "next/server";
import { track } from "@/server/analytics";
import { SHOP_COOKIE } from "@/server/auth/rules";
import { currentUser, destinationAfterSignIn } from "@/server/auth/session";
import { supabaseServer } from "@/server/auth/supabase";
import { recordSignIn } from "@/server/modules/people/profile";

// Google (OAuth, PKCE) lands here with a one-time code.
export async function GET(request: NextRequest) {
  const url = request.nextUrl;
  const code = url.searchParams.get("code");
  // Relative (NextRequest renames 127.0.0.1 to localhost, without the cookies); 303: docs/tenancy.md.
  const to = (path: string) =>
    new NextResponse(null, { status: 303, headers: { Location: path } });
  const fail = to("/entrar?error=google");
  if (!code) return fail;
  const supabase = await supabaseServer();
  const { error } = await supabase.auth.exchangeCodeForSession(code);
  if (error) return fail;
  const user = await currentUser();
  if (!user) return fail;
  await recordSignIn(user);
  await track(
    "sign_in_completed",
    { profileId: user.id },
    { method: "google" },
  );
  const path = await destinationAfterSignIn(
    user,
    url.searchParams.get("next") ?? undefined,
    request.cookies.get(SHOP_COOKIE)?.value,
  );
  // A path from destinationAfterSignIn is always same-origin.
  return to(path);
}
