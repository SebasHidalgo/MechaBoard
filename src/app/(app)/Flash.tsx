"use client";

import { useSearchParams } from "next/navigation";
import { AnswerToast } from "@/components/ui/toast";
import { flashOf } from "@/lib/flash";

const CARRIED = ["aviso"] as const;

// ?aviso=<code>: a redirect's answer, rendered by the server too; the address drops it once the scripts run.
export function Flash() {
  const code = useSearchParams().get("aviso");
  const said = flashOf(code);
  return (
    said && <AnswerToast {...said} id="aviso" stamp={code} from={CARRIED} />
  );
}
