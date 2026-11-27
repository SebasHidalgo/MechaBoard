import { afterEach, expect, it, vi } from "vitest";

// A page from an older version tells the server it met an action the server no longer knows:
// an expected event of a deploy, logged at the info level, never as a failure.
afterEach(() => vi.restoreAllMocks());

it("logs action.stale at the info level and answers with nothing", async () => {
  const info = vi.spyOn(console, "info").mockImplementation(() => {});
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  const { POST } = await import("@/app/version-nueva/route");
  const answer = await POST();
  expect(answer.status).toBe(204);
  expect(info).toHaveBeenCalledTimes(1);
  expect(JSON.parse(String(info.mock.calls[0][0]))).toEqual({
    event: "action.stale",
    level: "info",
  });
  expect(error).not.toHaveBeenCalled();
});
