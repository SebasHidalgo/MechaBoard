import { describe, expect, it, vi } from "vitest";
import { wholeAnswers } from "@/components/live/whole-answer";

// A live fetch's answer, whole or not at all (docs/realtime.md, "An answer cut short"); in real browsers, tests/auth-e2e/connection-live.spec.ts.
const cut = () => {
  let sent = false;
  return new Response(
    new ReadableStream({
      pull(c) {
        if (sent) c.error(new TypeError("Load failed"));
        else c.enqueue(new TextEncoder().encode("half"));
        sent = true;
      },
    }),
  );
};
const form = (parts: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(parts)) f.append(k, v);
  return f;
};
const live = {
  method: "POST",
  headers: { "next-action": "abc" },
  body: form({ "0": '["$K1"]' }),
};

describe("a live fetch's answer", () => {
  it("is refused when it was cut short", async () => {
    const fetch = wholeAnswers(vi.fn(async () => cut()));
    await expect(fetch("/app", live)).rejects.toThrow(TypeError);
  });
  it("is given whole, as it came", async () => {
    const own = new Response("all of it", { headers: { a: "b" } });
    const answer = await wholeAnswers(vi.fn(async () => own))("/app", live);
    expect(answer).toBe(own);
    expect(await answer.text()).toBe("all of it");
  });
  it.each([
    ["a person's save", { ...live, body: form({ "0": '["$K1"]', _1_a: "b" }) }],
    ["an action that sends no form", { ...live, body: "[]" }],
    ["a form sent to an address", { ...live, headers: {} }],
    ["a page", undefined],
  ])("leaves %s as it was", async (_, init) => {
    const answer = await wholeAnswers(vi.fn(async () => cut()))("/app", init);
    expect(answer.bodyUsed).toBe(false);
    await expect(answer.text()).rejects.toThrow(TypeError);
  });
});
