"use client";

import { useActionState } from "react";
import { staleSafe } from "@/lib/stale-action";
import { acceptReceiptAction } from "./actions";

// The «Acepto» form: a success leaves for its answer; a failure, with the scripts, says so here as the page does without them.
export function AcceptForm({
  formToken,
  failed,
  children,
}: {
  formToken: string;
  failed: React.ReactNode;
  children: React.ReactNode;
}) {
  const [answer, action] = useActionState(staleSafe(acceptReceiptAction), null);
  return (
    <form action={action} className="grid gap-4">
      <input type="hidden" name="formToken" value={formToken} />
      {answer && !answer.ok && failed}
      {children}
    </form>
  );
}
