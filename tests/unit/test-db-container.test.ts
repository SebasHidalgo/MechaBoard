import pg from "pg";
import { describe, expect, it } from "vitest";
import { answers, ensureAnswering } from "../../tools/db/container.mjs";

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

// The probe: a server that answers with an error is up, so its error stops the run as it is (a wrong
// password must not cost the container); only "starting up" and no answer at all mean wait.
const client = (fail: () => unknown) =>
  class {
    async connect() {
      throw fail();
    }
    async query() {}
    async end() {}
  };

const serverError = (message: string, code: string) =>
  Object.assign(new pg.DatabaseError(message, 0, "error"), { code });

describe("answers", () => {
  it("stops on the server's own refusal, without waiting or recreating", async () => {
    const d = fakeDocker(0);
    const refused = serverError("password authentication failed", "28P01");
    await expect(
      ensureAnswering(
        {
          ...d.deps,
          answers: () =>
            answers(
              "postgresql://x@127.0.0.1:1/x",
              5_000,
              client(() => refused),
            ),
        },
        { canRecreate: true, where: "127.0.0.1:41339" },
      ),
    ).rejects.toBe(refused);
    expect(d.calls).toEqual([]);
  });

  it.each([
    [
      "no answer",
      () =>
        Object.assign(new Error("connect ECONNREFUSED"), {
          code: "ECONNREFUSED",
        }),
    ],
    [
      "a server still starting",
      () => serverError("the database system is starting up", "57P03"),
    ],
    // A Node code of five capitals is the socket's, not the server's.
    [
      "a socket closed while it starts",
      () =>
        Object.assign(new Error("write EPIPE"), {
          code: "EPIPE",
        }),
    ],
  ])(
    "keeps waiting through %s, then says it does not answer",
    async (_, fail) => {
      await expect(
        answers("postgresql://x@127.0.0.1:1/x", 300, client(fail)),
      ).resolves.toBe(false);
    },
  );
});
