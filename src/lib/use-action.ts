"use client";

import { unstable_rethrow } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { STALE_VERSION, isStaleAction, reportStale } from "@/lib/stale-action";
import type { ActionResult } from "@/shared/result";

// The server's own words for a change that did not go through (src/server/modules/shops/messages.ts).
const NO_ANSWER = "No pudimos guardar el cambio. Intente de nuevo.";

// The page is from an older version: a toast that stays until the person reloads.
export function staleToast() {
  reportStale();
  toast.warning(STALE_VERSION, {
    id: "version-nueva",
    duration: Infinity,
    action: { label: "Recargar", onClick: () => window.location.reload() },
  });
}

// Runs a server action and gives its feedback: the design system's toast from the answer, on
// success (`success`, when given) or on error (unless the caller shows the error itself).
export function useAction<T>(
  action: () => Promise<ActionResult<T>>,
  {
    success,
    errorToast = true,
  }: { success?: string | ((data: T) => string); errorToast?: boolean } = {},
) {
  const [pending, setPending] = useState(false);
  const run = async () => {
    setPending(true);
    try {
      let answer: ActionResult<T>;
      try {
        answer = await action();
      } catch (e) {
        // Next's navigation (a redirect) goes on; a page from an older version says so and stays;
        // a request that got no answer is a refusal.
        unstable_rethrow(e);
        if (isStaleAction(e)) {
          staleToast();
          return { ok: false, error: STALE_VERSION, stale: true };
        }
        answer = { ok: false, error: NO_ANSWER };
      }
      if (answer.ok) {
        const said =
          typeof success === "function" ? success(answer.data) : success;
        if (said) toast.success(said);
      } else if (errorToast) toast.error(answer.error);
      return answer;
    } finally {
      setPending(false);
    }
  };
  return { run, pending };
}

// The fields a confirmation sends, as the form data an action reads.
export function fields(values: Record<string, string>) {
  const form = new FormData();
  for (const [name, value] of Object.entries(values)) form.set(name, value);
  return form;
}
