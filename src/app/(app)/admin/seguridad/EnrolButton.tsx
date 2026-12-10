"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { AnswerToast } from "@/components/ui/toast";
import { refusalToast } from "@/lib/answer";
import { staleSafe } from "@/lib/stale-action";
import type { ActionResult } from "@/shared/result";
import { startEnrolment } from "../factor-actions";

// Starts a new app's setup by a post, with or without the page's scripts.
export function EnrolButton({
  label,
  variant,
  answer,
}: {
  label: string;
  variant: "primary" | "outline";
  // Its refusal posted before the page's scripts (src/server/actions/carry.ts).
  answer: ActionResult<never> | null;
}) {
  const [state, action, pending] = useActionState(
    staleSafe(startEnrolment),
    answer,
  );
  const refused = refusalToast(state);
  return (
    <form action={action}>
      {refused && <AnswerToast {...refused} id="enrol" stamp={state} />}
      <Button
        type="submit"
        size="lg"
        variant={variant}
        className="w-full"
        disabled={pending}
      >
        {label}
      </Button>
    </form>
  );
}
