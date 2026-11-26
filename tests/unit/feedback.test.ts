import { describe, expect, it } from "vitest";
import { outcome } from "@/lib/feedback";

// Which toast an action's answer deserves: success only for a newly completed action.
describe("outcome", () => {
  it("is success when the completion count moves", () => {
    expect(outcome(0, { done: 1 })).toBe("success");
    expect(outcome(1, { done: 2 })).toBe("success");
  });

  it("is nothing when a refusal carries the old count, with field errors only", () => {
    // A good save, then an invalid phone: the answer keeps done = 1 and has no error text.
    expect(outcome(1, { done: 1 })).toBeNull();
  });

  it("is an error when the answer says so, whatever the count", () => {
    expect(outcome(1, { done: 1, error: "No pudimos guardar." })).toBe("error");
    expect(outcome(0, { error: "No pudimos guardar." })).toBe("error");
  });
});
