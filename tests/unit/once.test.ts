import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// One-time form tokens (docs/forms.md).
const jar = vi.hoisted(() => ({ set: [] as [string, string][] }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    set: (name: string, value: string) => jar.set.push([name, value]),
  }),
}));

const { redirect } = await import("next/navigation");
const { once, keepCookie, memoryStore, newFormToken, FORM_TOKEN } =
  await import("@/server/actions/once");
const { Refusal } = await import("@/server/actions/refusal");

let logs: string[];
beforeEach(() => {
  jar.set = [];
  logs = [];
  for (const level of ["info", "warn", "error"] as const)
    vi.spyOn(console, level).mockImplementation((t: unknown) => {
      logs.push(String(t));
    });
});
afterEach(() => vi.restoreAllMocks());

const fields = { name: "Taller Ñ", canton: "302" };
const counted = <T>(answer: () => Promise<T>) => {
  const fn = Object.assign(
    async () => {
      fn.runs++;
      return answer();
    },
    { runs: 0 },
  );
  return fn;
};
const caught = (p: Promise<unknown>) =>
  p.then(
    (v) => ({ value: v }),
    (e: unknown) => ({ error: e }),
  );

describe("a one-time form token", () => {
  it("is 43 URL-safe characters, new each time", () => {
    const a = newFormToken();
    expect(a).toMatch(/^[\w-]{43}$/);
    expect(newFormToken()).not.toBe(a);
    expect(FORM_TOKEN).toBe("formToken");
  });

  it("a second submission with the same token and fields runs nothing and answers as the first", async () => {
    const store = memoryStore();
    const token = newFormToken();
    const run = counted(async () => ({ link: "https://x/invitacion/abc" }));
    const first = await once({ form: "invite", token, fields, store }, run);
    const second = await once({ form: "invite", token, fields, store }, run);
    expect(run.runs).toBe(1);
    expect(second).toEqual(first);
    expect(logs.some((l) => l.includes('"form.replayed"'))).toBe(true);
  });

  it("another token, other fields or another form is a new submission", async () => {
    const store = memoryStore();
    const token = newFormToken();
    const run = counted(async () => null);
    await once({ form: "shop", token, fields, store }, run);
    await once({ form: "shop", token: newFormToken(), fields, store }, run);
    await once(
      { form: "shop", token, fields: { ...fields, name: "Otro" }, store },
      run,
    );
    await once({ form: "pilot", token, fields, store }, run);
    expect(run.runs).toBe(4);
  });

  it("a refusal that changed nothing gives the token back: the same submission runs again", async () => {
    const store = memoryStore();
    const token = newFormToken();
    let busy = true;
    const run = counted(async () => {
      if (busy) throw new Refusal("Intente de nuevo.");
      return "ok";
    });
    const first = await caught(
      once({ form: "shop", token, fields, store }, run),
    );
    expect(first).toEqual({ error: expect.any(Refusal) });
    busy = false;
    expect(await once({ form: "shop", token, fields, store }, run)).toBe("ok");
    expect(run.runs).toBe(2);
  });

  it("an unexpected failure gives the token back too", async () => {
    const store = memoryStore();
    const token = newFormToken();
    let fail = true;
    const run = counted(async () => {
      if (fail) throw new Error("boom");
      return "ok";
    });
    await caught(once({ form: "shop", token, fields, store }, run));
    fail = false;
    expect(await once({ form: "shop", token, fields, store }, run)).toBe("ok");
  });

  it("a refusal that saved something is the answer: the second gets the same refusal", async () => {
    const store = memoryStore();
    const token = newFormToken();
    const run = counted(async () => {
      throw new Refusal(
        "La invitación quedó creada, pero el correo no salió.",
        {
          changed: true,
          reason: "email_failed",
        },
      );
    });
    const first = await caught(
      once({ form: "invite", token, fields, store }, run),
    );
    const second = await caught(
      once({ form: "invite", token, fields, store }, run),
    );
    expect(run.runs).toBe(1);
    const e = (second as { error: InstanceType<typeof Refusal> }).error;
    expect(e).toBeInstanceOf(Refusal);
    expect(e.message).toBe((first as { error: Error }).error.message);
    expect(e.options).toEqual({ changed: true, reason: "email_failed" });
  });

  it("a value is the answer with the cookies it set too", async () => {
    const store = memoryStore();
    const token = newFormToken();
    const run = counted(async () => {
      await keepCookie("mechaboard_code", "nuevo", { path: "/entrar" });
      return { notice: "Le mandamos otro código." };
    });
    await once({ form: "code.resend", token, fields, store }, run);
    jar.set = [];
    const second = await once(
      { form: "code.resend", token, fields, store },
      run,
    );
    expect(run.runs).toBe(1);
    expect(second).toEqual({ notice: "Le mandamos otro código." });
    expect(jar.set).toEqual([["mechaboard_code", "nuevo"]]);
  });

  it("a replay hook answers a repeat instead, and may still give the stored answer", async () => {
    const store = memoryStore();
    const token = newFormToken();
    const run = counted(async () => redirect("/app"));
    const where = (r: unknown) =>
      String((r as { error: { digest?: string } }).error.digest).split(";")[2];
    await caught(once({ form: "code.step", token, fields, store }, run));
    const used = await caught(
      once(
        {
          form: "code.step",
          token,
          fields,
          store,
          replay: async () => redirect("/entrar/codigo?codigo=usado"),
        },
        run,
      ),
    );
    expect(where(used)).toBe("/entrar/codigo?codigo=usado");
    const stored = await caught(
      once(
        { form: "code.step", token, fields, store, replay: (s) => s() },
        run,
      ),
    );
    expect(where(stored)).toBe("/app");
    expect(run.runs).toBe(1);
  });

  it("a redirect is the answer, with the cookies it set on its way", async () => {
    const store = memoryStore();
    const token = newFormToken();
    const run = counted(async () => {
      await keepCookie("mechaboard_shop", "shop-1", { path: "/" });
      redirect("/app?creado=shop-1");
    });
    const first = await caught(
      once({ form: "shop", token, fields, store }, run),
    );
    jar.set = [];
    const second = await caught(
      once({ form: "shop", token, fields, store }, run),
    );
    expect(run.runs).toBe(1);
    expect(jar.set).toEqual([["mechaboard_shop", "shop-1"]]);
    const digest = (r: unknown) =>
      ((r as { error: { digest?: string } }).error.digest ?? "").split(";");
    expect(digest(second)).toEqual(digest(first));
    expect(digest(second)[2]).toBe("/app?creado=shop-1");
  });

  it("while the first is on its way, the second waits for its answer", async () => {
    const store = memoryStore();
    const token = newFormToken();
    let finish: (answer: string) => void = () => {};
    const run = counted(
      () => new Promise<string>((resolve) => (finish = resolve)),
    );
    const first = once({ form: "pilot", token, fields, store }, run);
    const second = once({ form: "pilot", token, fields, store }, run);
    await new Promise((r) => setTimeout(r, 50));
    finish("listo");
    expect(await Promise.all([first, second])).toEqual(["listo", "listo"]);
    expect(run.runs).toBe(1);
  });

  it("a second that waits too long is told the first is still on its way, and runs nothing", async () => {
    const store = memoryStore();
    const token = newFormToken();
    const run = counted(() => new Promise<string>(() => {}));
    void once({ form: "pilot", token, fields, store }, run);
    const second = await caught(
      once({ form: "pilot", token, fields, store, waitMs: 100 }, run),
    );
    expect(run.runs).toBe(1);
    const e = (second as { error: InstanceType<typeof Refusal> }).error;
    expect(e).toBeInstanceOf(Refusal);
    expect(e.options.reason).toBe("in_flight");
    // Something to wait out, not a failure: a warning toast.
    expect(e.options.tone).toBe("warning");
  });

  it("the store keeps neither the token, the fields nor the answer in the clear", async () => {
    const store = memoryStore();
    const token = newFormToken();
    const secret = "https://x/invitacion/el-enlace-secreto";
    await once({ form: "invite", token, fields, store }, async () => ({
      link: secret,
    }));
    const kept = [...store.rows()];
    expect(kept).toHaveLength(1);
    const [[key, sealed]] = kept;
    expect(key).toMatch(/^[0-9a-f]{64}$/);
    const raw = `${key} ${sealed?.toString("latin1")}`;
    for (const clear of [token, secret, "Taller Ñ", "invitacion"])
      expect(raw).not.toContain(clear);
  });

  it("without a token it runs as before, and the logs say so without naming any field", async () => {
    const store = memoryStore();
    const run = counted(async () => "ok");
    expect(
      await once({ form: "shop", token: undefined, fields, store }, run),
    ).toBe("ok");
    expect(
      await once({ form: "shop", token: "corto", fields, store }, run),
    ).toBe("ok");
    expect(run.runs).toBe(2);
    expect([...store.rows()]).toEqual([]);
    expect(logs.filter((l) => l.includes('"form.untokened"'))).toHaveLength(2);
    expect(logs.join("\n")).not.toContain("corto");
  });

  it("never writes the token to the logs", async () => {
    const store = memoryStore();
    const token = newFormToken();
    const run = async () => "ok";
    await once({ form: "shop", token, fields, store }, run);
    await once({ form: "shop", token, fields, store }, run);
    expect(logs.length).toBeGreaterThan(0);
    expect(logs.join("\n")).not.toContain(token);
  });
});
