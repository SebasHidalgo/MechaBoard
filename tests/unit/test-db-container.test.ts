import { describe, expect, it } from "vitest";
import { ensureAnswering } from "../../tools/db/container.mjs";

// The test database's container is used only once the database answers on its port: a container
// Docker calls running can still have no port or no Postgres behind it (a failed start).
function fakeDocker(answersAfter: number) {
  const calls: string[] = [];
  let recreated = 0;
  return {
    calls,
    deps: {
      recreate: async () => {
        calls.push("recreate");
        recreated++;
      },
      answers: async () => {
        calls.push("probe");
        return recreated >= answersAfter;
      },
    },
  };
}

describe("ensureAnswering", () => {
  it("uses a container that answers, as it is", async () => {
    const d = fakeDocker(0);
    await ensureAnswering(d.deps, {
      canRecreate: true,
      where: "127.0.0.1:41339",
    });
    expect(d.calls).toEqual(["probe"]);
  });

  it("recreates a container that does not answer, then uses it", async () => {
    const d = fakeDocker(1);
    await ensureAnswering(d.deps, {
      canRecreate: true,
      where: "127.0.0.1:41339",
    });
    expect(d.calls).toEqual(["probe", "recreate", "probe"]);
  });

  it("stops with a clear message when even a new container does not answer", async () => {
    const d = fakeDocker(2);
    await expect(
      ensureAnswering(d.deps, { canRecreate: true, where: "127.0.0.1:41339" }),
    ).rejects.toThrow(/does not answer on 127\.0\.0\.1:41339.*recreated/);
    expect(d.calls).toEqual(["probe", "recreate", "probe"]);
  });

  it("without Docker (CI's service), only waits and says what is wrong", async () => {
    const d = fakeDocker(1);
    await expect(
      ensureAnswering(d.deps, { canRecreate: false, where: "127.0.0.1:41339" }),
    ).rejects.toThrow(/does not answer on 127\.0\.0\.1:41339/);
    expect(d.calls).toEqual(["probe"]);
  });
});
