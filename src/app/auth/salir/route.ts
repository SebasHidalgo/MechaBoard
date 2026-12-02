import { NextResponse } from "next/server";
import { SHOP_COOKIE, sameOrigin, signInAgain } from "@/server/auth/rules";
import { supabaseServer } from "@/server/auth/supabase";
import { logStep } from "@/server/log";

// A route, not an action: a form post loads a new page, so nothing of the person's pages stays (shared computers).
export async function POST(request: Request) {
  const to = (path: string) =>
    new NextResponse(null, { status: 303, headers: { Location: path } });
  if (!sameOrigin(request.headers)) {
    logStep("sign_out.refused", { reason: "cross_site" });
    return to("/app");
  }
  // Read before signing out; a body that does not parse only loses the way back.
  const next = await request.formData().then(
    (form) => String(form.get("next") ?? ""),
    () => "",
  );
  const supabase = await supabaseServer();
  // If the global sign-out fails (network, 5xx), the local one still clears this browser's session.
  const { error } = await supabase.auth.signOut();
  if (error) await supabase.auth.signOut({ scope: "local" });
  const response = to(signInAgain(next));
  response.cookies.set(SHOP_COOKIE, "", { path: "/", expires: new Date(0) });
  return response;
}
