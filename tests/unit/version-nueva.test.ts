import { afterEach, describe, expect, it, vi } from "vitest";

// Only this site's pages may report a stale action: anyone else could fill the logs.
afterEach(() => vi.restoreAllMocks());

const { POST } = await import("@/app/version-nueva/route");
const ask = (origin?: string) =>
  POST(
    new Request("http://127.0.0.1:3000/version-nueva", {
      method: "POST",
      headers: {
        host: "127.0.0.1:3000",
        ...(origin ? { origin } : {}),
      },
    }),
  );

describe("/version-nueva", () => {
  it("logs action.stale at the info level for a page of this site", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const answer = await ask("http://127.0.0.1:3000");
    expect(answer.status).toBe(204);
    expect(info).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(info.mock.calls[0][0]))).toEqual({
      event: "action.stale",
      level: "info",
    });
    expect(error).not.toHaveBeenCalled();
  });

  it.each([
    ["another site", "https://evil.example"],
    ["no origin", undefined],
  ])("refuses %s, and logs nothing", async (_, origin) => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    expect((await ask(origin)).status).toBe(403);
    expect(info).not.toHaveBeenCalled();
  });
});
