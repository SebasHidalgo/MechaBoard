"use client";

import { useSearchParams } from "next/navigation";
import { useEffect } from "react";
import { AnswerToast } from "@/components/ui/toast";
import { flashOf } from "@/lib/flash";

// ?aviso=<code>: a redirect's answer, rendered by the server too; the address drops it once the scripts run.
export function Flash() {
  const code = useSearchParams().get("aviso");
  const said = flashOf(code);
  useEffect(() => {
    if (!code) return;
    const url = new URL(window.location.href);
    url.searchParams.delete("aviso");
    window.history.replaceState(null, "", url);
  }, [code]);
  return said && <AnswerToast {...said} id="aviso" stamp={code} />;
}
