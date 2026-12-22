"use client";

import { useActionState } from "react";
import { staleSafe } from "@/lib/stale-action";
import type { ActionResult } from "@/shared/result";

// One of the link page's forms: an answer leaves for the page's address; a failure, with the scripts, says so here as the page does without them.
export function PageForm({
  action,
  formToken,
  failed,
  className,
  children,
}: {
  action: (
    previous: ActionResult<never> | null,
    form: FormData,
  ) => Promise<ActionResult<never>>;
  formToken?: string;
  failed: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  const [answer, run] = useActionState(staleSafe(action), null);
  return (
    <form action={run} className={className}>
      {formToken && <input type="hidden" name="formToken" value={formToken} />}
      {answer && !answer.ok && failed}
      {children}
    </form>
  );
}
