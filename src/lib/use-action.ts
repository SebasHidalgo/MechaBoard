"use client";

import { useState } from "react";
import { toast } from "sonner";
import type { ActionResult } from "@/shared/result";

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
      const answer = await action();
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
