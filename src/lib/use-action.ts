"use client";

import { unstable_rethrow } from "next/navigation";
import { useState } from "react";
import { toast } from "@/components/ui/toast";
import {
  NO_CONNECTION,
  STALE_VERSION,
  isNetworkFailure,
  isStaleAction,
  reached,
  reportStale,
} from "@/lib/stale-action";
import type { ActionResult } from "@/shared/result";

// The server's own words for a change that did not go through (src/server/modules/shops/messages.ts).
const NO_ANSWER = "No pudimos guardar el cambio. Intente de nuevo.";

// The app is from an older version: a toast that stays, on every page, until the person reloads.
export function staleToast() {
  reportStale();
  toast.warning(STALE_VERSION, {
    action: { label: "Recargar", run: () => window.location.reload() },
  });
}

type Said<T> = { success?: string | ((data: T) => string) };

/** Runs a server action outside a form and toasts its answer (docs/design-system.md). */
export async function answered<T>(
  action: () => Promise<ActionResult<T>>,
  { success }: Said<T> = {},
): Promise<ActionResult<T>> {
  let answer: ActionResult<T>;
  try {
    answer = await action();
    reached();
  } catch (e) {
    if (!isNetworkFailure(e)) reached();
    // Next's redirect goes on; a request that got no answer is a refusal.
    unstable_rethrow(e);
    if (isStaleAction(e)) {
      staleToast();
      return { ok: false, error: STALE_VERSION, stale: true };
    }
    answer = {
      ok: false,
      error: isNetworkFailure(e) ? NO_CONNECTION : NO_ANSWER,
    };
  }
  if (answer.ok) {
    const said = typeof success === "function" ? success(answer.data) : success;
    if (said) toast.success(said);
  } else toast[answer.tone ?? "error"](answer.error, { id: answer.error });
  return answer;
}

/** The same, with whether it is still on its way. */
export function useAction<T>(
  action: () => Promise<ActionResult<T>>,
  said?: Said<T>,
) {
  const [pending, setPending] = useState(false);
  const run = async () => {
    setPending(true);
    try {
      return await answered(action, said);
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
