// Which toast an action's answer deserves. Answers keep the completion count across refusals, so
// success is only a count that moved since the last one shown; an error is whatever says so.
export function outcome(
  lastDone: number,
  answer: { error?: string; done?: number },
): "success" | "error" | null {
  if (answer.error) return "error";
  if (answer.done && answer.done !== lastDone) return "success";
  return null;
}
