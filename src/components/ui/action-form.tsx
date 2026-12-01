"use client";

import { useActionState } from "react";
import { refusalToast } from "@/lib/answer";
import { staleSafe } from "@/lib/stale-action";
import type { ActionResult } from "@/shared/result";
import { AnswerToast } from "./toast";

// For an action that redirects: it answers only on a refusal, a toast.
export function ActionForm<T>({
  action,
  className,
  children,
}: {
  action: (
    previous: ActionResult<T> | null,
    form: FormData,
  ) => Promise<ActionResult<T>>;
  className?: string;
  children: React.ReactNode;
}) {
  const [state, dispatch] = useActionState(staleSafe(action), null);
  const refused = refusalToast(state);
  return (
    <form action={dispatch} className={className}>
      {refused && <AnswerToast {...refused} stamp={state} />}
      {children}
    </form>
  );
}
