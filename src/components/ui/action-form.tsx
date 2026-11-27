"use client";

import { useActionState } from "react";
import type { ActionResult } from "@/shared/result";

// A form whose action moves on (a redirect) and answers only when something went wrong, which it
// shows under its buttons. The browser posts it before the page's scripts arrive.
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
  const [state, dispatch] = useActionState(action, null);
  return (
    <form action={dispatch} className={className}>
      {children}
      {state?.ok === false && (
        <p role="alert" className="text-app-label font-semibold text-danger">
          {state.error}
        </p>
      )}
    </form>
  );
}
