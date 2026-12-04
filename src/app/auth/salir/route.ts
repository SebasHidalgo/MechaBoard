import { NextResponse } from "next/server";
import type { FlashCode } from "@/lib/flash";
import { ENROL_COOKIE } from "@/server/auth/enrolment";
import {
  ADMIN_COOKIE,
  SHOP_COOKIE,
  safeNext,
  sameOrigin,
  signInAgain,
} from "@/server/auth/rules";
import { supabaseServer } from "@/server/auth/supabase";
import { logStep } from "@/server/log";

const REFUSED: FlashCode = "sesion-abierta";

// A route, not an action: a form post loads a new page, so nothing of the person's pages stays (shared computers).
export async function POST(request: Request) {
  const to = (path: string) =>
    new NextResponse(null, { status: 303, headers: { Location: path } });
  // Read first; a body that does not parse only loses the way back.
  const next = await request.formData().then(
    (form) => String(form.get("next") ?? ""),
    () => "",
  );
  if (!sameOrigin(request.headers)) {
    logStep("sign_out.refused", { reason: "cross_site" });
    // Still signed in: back where the person belongs, with an error toast (docs/design-system.md, "Messages").
    return to(
      `/auth/destino?${new URLSearchParams({ next: safeNext(next), aviso: REFUSED })}`,
    );
  }
  const supabase = await supabaseServer();
  // If the global sign-out fails (network, 5xx), the local one still clears this browser's session.
  const { error } = await supabase.auth.signOut();
  if (error) await supabase.auth.signOut({ scope: "local" });
  const response = to(signInAgain(next));
  response.cookies.set(SHOP_COOKIE, "", { path: "/", expires: new Date(0) });
  response.cookies.set(ADMIN_COOKIE, "", { path: "/", expires: new Date(0) });
  response.cookies.set(ENROL_COOKIE, "", {
    path: "/admin/seguridad",
    expires: new Date(0),
  });
  return response;
}
