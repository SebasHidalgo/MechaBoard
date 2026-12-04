"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { AnswerToast } from "@/components/ui/toast";
import { refusalToast } from "@/lib/answer";
import { staleSafe } from "@/lib/stale-action";
import { startEnrolment } from "../factor-actions";

// Starts a new app's setup by a post, with or without the page's scripts.
export function EnrolButton({
  label,
  variant,
}: {
  label: string;
  variant: "primary" | "outline";
}) {
  const [state, action, pending] = useActionState(
    staleSafe(startEnrolment),
    null,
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
