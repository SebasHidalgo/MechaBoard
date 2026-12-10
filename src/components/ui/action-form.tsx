"use client";

import { useActionState } from "react";
import { refusalToast } from "@/lib/answer";
import { staleSafe } from "@/lib/stale-action";
import type { ActionResult } from "@/shared/result";
import { AnswerToast } from "./toast";

// For an action that redirects: it answers only on a refusal, a toast.
export function ActionForm<T>({
  action,
  answer = null,
  className,
  children,
}: {
  action: (
    previous: ActionResult<T> | null,
    form: FormData,
  ) => Promise<ActionResult<T>>;
  // Its refusal posted before the page's scripts (src/server/actions/carry.ts).
  answer?: ActionResult<never> | null;
  className?: string;
  children: React.ReactNode;
}) {
  const [state, dispatch] = useActionState(staleSafe(action), answer);
  const refused = refusalToast(state);
  return (
    <form action={dispatch} className={className}>
      {refused && <AnswerToast {...refused} stamp={state} />}
      {children}
    </form>
  );
}
