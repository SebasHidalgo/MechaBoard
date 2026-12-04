import { unstable_getResponseFromNextConfig } from "next/experimental/testing/server";
import { afterEach, describe, expect, it } from "vitest";
import { loadNextConfig, unloadNextConfig } from "../support/next-config";

afterEach(unloadNextConfig);

describe("/crear-taller, closed while shops open by invitation (F1-K)", () => {
  it("sends to /sin-taller with a redirect no browser keeps, so reopening it is a small change (R16)", async () => {
    const answer = await unstable_getResponseFromNextConfig({
      url: "https://www.mechaboard.com/crear-taller",
      nextConfig: await loadNextConfig(),
    });
    expect(answer.status).toBe(307);
    expect(new URL(answer.headers.get("location")!, "https://x").pathname).toBe(
      "/sin-taller",
    );
  });
});
