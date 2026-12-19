import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// A photo's link is given again to the person who got it, while more than half its life is left (docs/f2.md, R9).
const signer = vi.hoisted(() => ({ calls: [] as string[][], n: 0 }));
vi.mock("@/server/log", () => ({ logStep: () => {} }));
vi.mock("@/server/auth/supabase", () => ({
  supabaseServer: async () => ({
    storage: {
      from: () => ({
        createSignedUrls: async (paths: string[]) => {
          signer.calls.push(paths);
          signer.n += 1;
          return {
            data: paths.map((path) => ({
              path,
              signedUrl: `https://files.test/${path}?t=${signer.n}`,
              error: null,
            })),
            error: null,
          };
        },
      }),
    },
  }),
}));

const { signedLinks } = await import("@/server/photos/storage");

const ana = { profileId: "ana" };
const beto = { profileId: "beto" };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-18T15:00:00Z"));
  signer.calls = [];
});
afterEach(() => vi.useRealTimers());

describe("a photo's signed link", () => {
  it("is given again to the same person for the same file, without asking Storage", async () => {
    const first = await signedLinks(["s/r/a/thumb.jpg"], 600, ana);
    const again = await signedLinks(["s/r/a/thumb.jpg"], 600, ana);
    expect(again.get("s/r/a/thumb.jpg")).toBe(first.get("s/r/a/thumb.jpg"));
    expect(signer.calls).toEqual([["s/r/a/thumb.jpg"]]);
  });

  it("is never given to another person: they get one of their own", async () => {
    const hers = await signedLinks(["s/r/b/thumb.jpg"], 600, ana);
    const his = await signedLinks(["s/r/b/thumb.jpg"], 600, beto);
    expect(his.get("s/r/b/thumb.jpg")).not.toBe(hers.get("s/r/b/thumb.jpg"));
    expect(signer.calls).toHaveLength(2);
  });

  it("is signed again past half its life, and asks only for the files it lacks", async () => {
    const first = await signedLinks(["s/r/c/thumb.jpg"], 600, ana);
    vi.setSystemTime(new Date("2026-12-18T15:04:59Z"));
    await signedLinks(["s/r/c/thumb.jpg", "s/r/d/thumb.jpg"], 600, ana);
    expect(signer.calls.at(-1)).toEqual(["s/r/d/thumb.jpg"]);
    vi.setSystemTime(new Date("2026-12-18T15:05:01Z"));
    const later = await signedLinks(["s/r/c/thumb.jpg"], 600, ana);
    expect(signer.calls.at(-1)).toEqual(["s/r/c/thumb.jpg"]);
    expect(later.get("s/r/c/thumb.jpg")).not.toBe(first.get("s/r/c/thumb.jpg"));
  });

  it("of one length is not given for another: the full photo's lasts a minute", async () => {
    await signedLinks(["s/r/e/photo.jpg"], 600, ana);
    await signedLinks(["s/r/e/photo.jpg"], 60, ana);
    expect(signer.calls).toHaveLength(2);
  });
});
