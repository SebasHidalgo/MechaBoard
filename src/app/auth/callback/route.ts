import { type NextRequest, NextResponse } from "next/server";
import { track } from "@/server/analytics";
import {
  ADMIN_COOKIE,
  SHOP_COOKIE,
  refusedByHook,
  signInSaying,
  wrongGoogleAccount,
} from "@/server/auth/rules";
import {
  currentUser,
  destinationAfterSignIn,
  markAdmin,
} from "@/server/auth/session";
import { supabaseServer } from "@/server/auth/supabase";
import { leadsToTeamLink } from "@/server/modules/invitations/accept";
import { recordSignIn } from "@/server/modules/people/profile";
import { deleteEmptyAccount } from "@/server/modules/registration/retention";

// Google (OAuth, PKCE) lands here with a one-time code.
export async function GET(request: NextRequest) {
  const url = request.nextUrl;
  const code = url.searchParams.get("code");
  // Relative (NextRequest renames 127.0.0.1 to localhost, without the cookies); 303: docs/tenancy.md.
  const to = (path: string) =>
    new NextResponse(null, { status: 303, headers: { Location: path } });
  const next = url.searchParams.get("next") ?? undefined;
  // Auth's hook refused the account (docs/tenancy.md, "Sign-in codes"): the page says why; anything else, that Google failed.
  if (!code)
    return to(
      refusedByHook(url.searchParams)
        ? wrongGoogleAccount("sin-invitacion", next)
        : signInSaying("google", next),
    );
  const fail = to(signInSaying("google", next));
  const supabase = await supabaseServer();
  const { error } = await supabase.auth.exchangeCodeForSession(code);
  if (error) return fail;
  const user = await currentUser();
  if (!user) return fail;
  const teamLink = await leadsToTeamLink(user, next);
  // Google makes an account on its own: one with no profile and no open invitation goes at once.
  if (!teamLink && (await deleteEmptyAccount(user.id))) {
    await supabase.auth.signOut({ scope: "local" });
    return to(wrongGoogleAccount("sin-cuenta", next));
  }
  await recordSignIn(user, teamLink);
  await track(
    "sign_in_completed",
    { profileId: user.id },
    { method: "google" },
  );
  const path = await destinationAfterSignIn(
    user,
    next,
    request.cookies.get(SHOP_COOKIE)?.value,
  );
  // A path from destinationAfterSignIn is always same-origin.
  const response = to(path);
  markAdmin(
    response.cookies,
    request.headers,
    user,
    path,
    request.cookies.has(ADMIN_COOKIE),
  );
  return response;
}
