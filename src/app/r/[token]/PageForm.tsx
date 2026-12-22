"use client";

import { createContext, useActionState } from "react";
import { Notice } from "@/components/ui/notice";
import { staleSafe } from "@/lib/stale-action";
import type { ActionResult } from "@/shared/result";

/** The form's last answer in place, a new one each time: React has emptied the fields by then. */
export const FormAnswer = createContext<ActionResult<never> | null>(null);

// A page older than the last deploy: no try goes through until it is loaded again (docs/tenancy.md, "Code boundaries").
const Stale = () => (
  <Notice tone="warning" title="Hay una versión nueva de esta página">
    Recárguela para seguir.{" "}
    <button
      type="button"
      onClick={() => window.location.reload()}
      className="inline-flex min-h-tap items-center font-bold text-ink underline underline-offset-4 focus-visible:outline-3 focus-visible:outline-focus"
    >
      Recargar
    </button>
  </Notice>
);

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
      {answer && !answer.ok && (answer.stale ? <Stale /> : failed)}
      <FormAnswer value={answer}>{children}</FormAnswer>
    </form>
  );
}
