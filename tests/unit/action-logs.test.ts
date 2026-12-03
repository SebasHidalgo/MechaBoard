import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { brand } from "@/lib/brand";

vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/server/auth/session", () => ({
  currentUser: async () => null,
  requireShopSession: async () => null,
}));

const { publicAction, Refusal } = await import("@/server/actions/build");
const { LastOwnerError } = await import("@/server/db");
const { InviteEmailError } = await import("@/server/modules/shops/members");

const EMAIL = "ana.perez@example.com";
type Line = Record<string, unknown>;
let lines: { level: string; line: Line }[];
beforeEach(() => {
  lines = [];
  for (const level of ["info", "warn", "error", "log"] as const)
    vi.spyOn(console, level).mockImplementation((text: unknown) => {
      lines.push({ level, line: JSON.parse(String(text)) as Line });
    });
});
afterEach(() => vi.restoreAllMocks());

const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};
const failing = (e: unknown) =>
  publicAction({ schema: z.object({ email: z.string() }) }, async () => {
    throw e;
  });

describe("an action's logs", () => {
  it("a refusal it expects: action.rejected at info, with its reason code", async () => {
    const answer = await failing(new LastOwnerError())(form({ email: EMAIL }));
    expect(answer.ok).toBe(false);
    expect(lines).toEqual([
      {
        level: "info",
        line: expect.objectContaining({
          event: "action.rejected",
          level: "info",
          reason: "LastOwnerError",
        }),
      },
    ]);
  });

  it("a refusal that carries an email never writes it", async () => {
    const e = new InviteEmailError("already_member", `Ana <${EMAIL}>`);
    const refusal = new Refusal(`No se pudo con ${EMAIL}`, { reason: "x" });
    await failing(e)(form({ email: EMAIL }));
    await failing(refusal)(form({ email: EMAIL }));
    expect(lines.map((l) => l.line)).toEqual([
      expect.objectContaining({
        event: "action.rejected",
        reason: "InviteEmailError:already_member",
      }),
      expect.objectContaining({ event: "action.rejected", reason: "x" }),
    ]);
    expect(JSON.stringify(lines)).not.toContain(EMAIL);
    expect(JSON.stringify(lines)).not.toContain("example.com");
  });

  it("an invalid form is a refusal too, named by its fields, never their values", async () => {
    const action = publicAction(
      { schema: z.object({ email: z.email() }) },
      async () => null,
    );
    await action(form({ email: "no-es-correo" }));
    expect(lines).toEqual([
      {
        level: "info",
        line: expect.objectContaining({
          event: "action.rejected",
          reason: "invalid",
          fields: "email",
        }),
      },
    ]);
    expect(JSON.stringify(lines)).not.toContain("no-es-correo");
  });

  it("an invalid form logs only the field names the code declares, never one the sender made up", async () => {
    const action = publicAction(
      { schema: z.record(z.string(), z.string()) },
      async () => null,
    );
    const f = new FormData();
    f.set(EMAIL, new Blob(["x"]));
    await action(f);
    expect(lines).toEqual([
      {
        level: "info",
        line: expect.objectContaining({
          event: "action.rejected",
          reason: "invalid",
          invalid: 1,
        }),
      },
    ]);
    expect(JSON.stringify(lines)).not.toContain(EMAIL);
  });

  it.each([
    [
      "a circular object",
      (() => {
        const o: Record<string, unknown> = {};
        o.self = o;
        return o;
      })(),
    ],
    ["a bigint", 1n],
  ])("%s thrown still logs a failure with an id", async (_, thrown) => {
    const answer = await failing(thrown)(form({ email: "x" }));
    expect(lines).toHaveLength(1);
    expect(lines[0].level).toBe("error");
    expect(lines[0].line.errorId).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
    expect(answer).toMatchObject({ ok: false });
    expect((answer as { error: string }).error).toContain(
      String(lines[0].line.errorId),
    );
  });

  it("anything else: action.failed at error, with name, message, stack, cause and an id", async () => {
    const cause = new Error(`duplicate key (email)=(${EMAIL}) phone 8888-1111`);
    const e = new TypeError(`Cannot read ${EMAIL} from 10.1.2.3`, { cause });
    const answer = await failing(e)(form({ email: EMAIL }));
    expect(lines).toHaveLength(1);
    const { level, line } = lines[0];
    expect(level).toBe("error");
    expect(line).toMatchObject({
      event: "action.failed",
      level: "error",
      kind: "public",
      name: "TypeError",
    });
    expect(line.errorId).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
    expect(line.message).toContain("Cannot read");
    expect(line.stack).toContain("TypeError");
    expect(JSON.stringify(line.cause)).toContain("duplicate key");
    // No address, phone or IP, wherever it was.
    const text = JSON.stringify(line);
    for (const secret of [EMAIL, "8888-1111", "10.1.2.3"])
      expect(text).not.toContain(secret);
    // The person reads the same id.
    expect(answer).toMatchObject({
      ok: false,
      error: `Algo salió mal. Si vuelve a pasar, escríbanos a ${brand.email} con el código ${String(line.errorId)}.`,
    });
  });

  it("each failure gets its own id", async () => {
    await failing(new Error("a"))(form({ email: "x" }));
    await failing(new Error("b"))(form({ email: "x" }));
    expect(lines[0].line.errorId).not.toBe(lines[1].line.errorId);
  });
});

describe("where a line was written", () => {
  const saved = process.env.VERCEL_REGION;
  afterEach(() => {
    if (saved === undefined) delete process.env.VERCEL_REGION;
    else process.env.VERCEL_REGION = saved;
  });

  it("on Vercel, every line names the region its function ran in, not the request's edge", async () => {
    const { logStep, logFailure } = await import("@/server/log");
    process.env.VERCEL_REGION = "pdx1";
    logStep("job.pilot_retention", { deleted: 0 });
    logFailure("job.unconfigured");
    expect(lines.map((l) => l.line.region)).toEqual(["pdx1", "pdx1"]);
  });

  it("off Vercel, a line has no region", async () => {
    const { logStep } = await import("@/server/log");
    delete process.env.VERCEL_REGION;
    logStep("job.pilot_retention", { deleted: 0 });
    expect(lines[0].line).not.toHaveProperty("region");
  });
});
