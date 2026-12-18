import { beforeEach, describe, expect, it, vi } from "vitest";

// The photo's route (docs/f2.md, R9, F2-I2): the files a send leaves behind go at once, as the person who sent them.
const req = vi.hoisted(() => ({
  later: [] as (() => unknown)[],
  record: async (): Promise<unknown> => ({
    ok: true,
    replaced: false,
    thumbPath: "s/r/f/thumb.jpg",
  }),
  dropped: [] as string[][],
  takenOut: 0,
}));
vi.mock("next/server", () => ({
  after: (fn: () => unknown) => req.later.push(fn),
  connection: async () => {},
}));
vi.mock("@/server/auth/session", () => ({
  shopSession: async () => ({
    ok: true,
    session: { ctx: { shopId: "shop-1", profileId: "person-1" } },
  }),
}));
vi.mock("@/server/log", () => ({ logUnexpected: () => {} }));
vi.mock("@/server/photos/jpeg", () => ({
  cleanJpeg: (bytes: Uint8Array) => ({ bytes, width: 400, height: 300 }),
}));
vi.mock("@/server/photos/storage", () => ({
  THUMB_SECONDS: 600,
  storePhoto: async () => true,
  dropFiles: async (paths: string[]) => {
    req.dropped.push(paths);
    return paths;
  },
  signedLinks: async () => new Map(),
}));
vi.mock("@/server/modules/receptions/photos", () => ({
  photoInput: () => ({
    receptionId: "r",
    slot: "front",
    zone: null,
    caption: null,
    unmark: false,
  }),
  photoPlace: async () => ({
    ok: true,
    id: "p",
    path: "s/r/f/photo.jpg",
    thumbPath: "s/r/f/thumb.jpg",
    recorded: false,
  }),
  recordPhoto: () => req.record(),
  dropTakenOut: async () => {
    req.takenOut += 1;
  },
}));

const { POST } = await import("@/app/(app)/app/recibir/foto/route");

function send() {
  const form = new FormData();
  form.set("shopId", "shop-1");
  form.set("receptionId", "r");
  form.set("slot", "front");
  form.set("photo", new File([new Uint8Array([1])], "foto.jpg"));
  form.set("thumb", new File([new Uint8Array([2])], "miniatura.jpg"));
  return POST(
    new Request("https://taller.test/app/recibir/foto", {
      method: "POST",
      headers: { origin: "https://taller.test", host: "taller.test" },
      body: form,
    }) as Parameters<typeof POST>[0],
  );
}
async function afterwards() {
  for (const fn of req.later.splice(0)) await fn();
}

beforeEach(() => {
  req.later.length = 0;
  req.dropped.length = 0;
  req.takenOut = 0;
});

describe("the files a send leaves", () => {
  it("go at once when recording throws, and the error still reaches the server's log", async () => {
    req.record = async () => {
      throw new Error("the database went away");
    };
    await expect(send()).rejects.toThrow("the database went away");
    await afterwards();
    expect(req.dropped).toEqual([["s/r/f/photo.jpg", "s/r/f/thumb.jpg"]]);
  });

  it("go at once when the database refuses the photo", async () => {
    req.record = async () => ({ ok: false, problem: "zona" });
    const answer = await send();
    expect(answer.status).toBe(409);
    await afterwards();
    expect(req.dropped).toEqual([["s/r/f/photo.jpg", "s/r/f/thumb.jpg"]]);
  });

  it("go at once when a send repeated meanwhile recorded first; the first one's stand", async () => {
    req.record = async () => ({
      ok: true,
      replaced: false,
      thumbPath: "s/r/e/thumb.jpg",
    });
    expect((await send()).status).toBe(200);
    await afterwards();
    expect(req.dropped).toEqual([["s/r/f/photo.jpg", "s/r/f/thumb.jpg"]]);
  });

  it("stay when the photo is recorded; the one it took the place of goes at once, as the person", async () => {
    req.record = async () => ({
      ok: true,
      replaced: true,
      thumbPath: "s/r/f/thumb.jpg",
    });
    expect((await send()).status).toBe(200);
    await afterwards();
    expect(req.dropped).toEqual([]);
    expect(req.takenOut).toBe(1);
  });
});
