"use client";

import { useState } from "react";
import { noLongerSo } from "@/lib/reception";
import type { ActionResult } from "@/shared/result";

/** Whether a refusal about the rest of the reception has nothing left to say: what it said is no longer so, or stopped being so once it was said (`stop` is stopOf's). */
export function useNoLongerSo(
  state: ActionResult<unknown> | null,
  stop: string | null,
) {
  const [said, setSaid] = useState<{ answer: unknown; over: boolean }>();
  const over = state?.ok === false && noLongerSo(state.error, stop);
  const known = said?.answer === state ? said : undefined;
  if (state && (known ? over && !known.over : !over))
    setSaid({ answer: state, over });
  return over || !!known?.over;
}
