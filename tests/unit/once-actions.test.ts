import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

// The action builder's side of a form that never sends twice (docs/forms.md).
const req = vi.hoisted(() => ({ scripts: true }));
vi.mock("next/headers", () => ({
  headers: async () =>
    new Headers(req.scripts ? { "next-action": "abc123" } : {}),
  cookies: async () => ({ set: () => {}, get: () => undefined }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/server/auth/session", () => ({
  currentUser: async () => null,
  requireShopSession: async () => null,
}));

const { publicAction, Refusal } = await import("@/server/actions/build");
const { memoryStore, newFormToken } = await import("@/server/actions/once");

beforeEach(() => {
  req.scripts = true;
  vi.spyOn(console, "info").mockImplementation(() => {});
});

const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};
const redirectOf = (e: unknown) =>
  String((e as { digest?: string }).digest ?? "").split(";")[2];

describe("a form posted before the page's scripts", () => {
  const save = publicAction(
    {
      schema: z.object({ name: z.string().min(2) }),
      after: () => "/app/perfil?guardado=1",
    },
    async () => null,
  );

  it("ends in a redirect to its plain page once it succeeds", async () => {
    req.scripts = false;
    const thrown = await save(form({ name: "Ñandú" })).catch((e: unknown) => e);
    expect(redirectOf(thrown)).toBe("/app/perfil?guardado=1");
  });

  it("with the scripts, answers in place", async () => {
    expect(await save(form({ name: "Ñandú" }))).toEqual({
      ok: true,
      data: null,
    });
  });

  it("a refusal is still an answer in place", async () => {
    req.scripts = false;
    expect(await save(form({ name: "Ñ" }))).toMatchObject({ ok: false });
  });
});

describe("a refusal posted before the page's scripts", () => {
  const save = publicAction(
    {
      schema: z.object({ id: z.string() }),
      refused: (r, sent) =>
        `/clientes/${sent.get("id")}?campos=${r?.options.reason}`,
    },
    async () => {
      throw new Refusal("Ya existe.", {
        reason: "phone",
        fieldErrors: { phone: "Ya existe." },
        existing: { field: "phone", id: "c-1", name: "Begoña Núñez" },
      });
    },
  );

  it("lands where its form says, by what was sent", async () => {
    req.scripts = false;
    const thrown = await save(form({ id: "Ñ1" })).catch((e: unknown) => e);
    expect(redirectOf(thrown)).toBe("/clientes/Ñ1?campos=phone");
  });

  it("with the scripts, carries the record it points to", async () => {
    expect(await save(form({ id: "Ñ1" }))).toMatchObject({
      ok: false,
      fieldErrors: { phone: "Ya existe." },
      existing: { field: "phone", id: "c-1", name: "Begoña Núñez" },
    });
  });
});

describe("a one-time form", () => {
  const made = () => {
    const store = memoryStore();
    const body = vi.fn(async ({ name }: { name: string }) => ({ name }));
    const action = publicAction(
      {
        schema: z.object({ name: z.string().min(2) }),
        once: "shop",
        onceStore: async () => store,
      },
      body,
    );
    return { action, body };
  };

  it("runs once per token and fields; the second answers as the first", async () => {
    const { action, body } = made();
    const token = newFormToken();
    const first = await action(form({ name: "Ñandú", formToken: token }));
    const second = await action(form({ name: "Ñandú", formToken: token }));
    expect(second).toEqual(first);
    expect(body).toHaveBeenCalledTimes(1);
  });

  it("a new token runs again", async () => {
    const { action, body } = made();
    await action(form({ name: "Ñandú", formToken: newFormToken() }));
    await action(form({ name: "Ñandú", formToken: newFormToken() }));
    expect(body).toHaveBeenCalledTimes(2);
  });

  it("a refusal hands back what was typed, never the token", async () => {
    const action = publicAction(
      { schema: z.object({ name: z.string() }), once: "shop" },
      async () => {
        throw new Refusal("No.");
      },
    );
    const token = newFormToken();
    const answer = await action(form({ name: "Ñandú", formToken: token }));
    expect(answer).toMatchObject({ ok: false, values: { name: "Ñandú" } });
    expect(JSON.stringify(answer)).not.toContain(token);
  });
});

// Every action that creates or sends something says so; tests/unit/actions.test.ts finds the files.
const ONCE = Symbol.for("mechaboard.once");
describe("which actions carry a one-time token", () => {
  it("exactly those that create or send something", async () => {
    const dir = join(__dirname, "../../src/app");
    const files = (readdirSync(dir, { recursive: true }) as string[])
      .filter((f) => /actions\.ts$/.test(f))
      .map((f) => join(dir, f))
      .filter((f) => readFileSync(f, "utf8").includes('"use server"'));
    const carried: Record<string, unknown> = {};
    for (const f of files)
      for (const [name, value] of Object.entries(
        (await import(/* @vite-ignore */ f)) as Record<string, unknown>,
      ))
        carried[name] = Reflect.get(value as object, ONCE) ?? null;
    expect(carried).toEqual({
      requestPilot: "pilot",
      requestCode: "code",
      codeStep: "code.step",
      continueWithGoogle: null,
      saveName: "name",
      registrationCode: "code",
      saveRegistrationName: "name",
      openRegisteredShop: "shop",
      acceptPendingAction: "accept",
      acceptAction: "accept",
      reviewInvitation: null,
      sendInvitation: "admin.invite",
      resendInvitationAction: "admin.resend",
      revokeInvitationAction: null,
      startEnrolment: null,
      confirmFactor: null,
      verifyFactor: null,
      removeFactor: null,
      updateShopAction: null,
      saveProfileAction: null,
      inviteAction: "invite",
      resendAction: "resend",
      revokeAction: null,
      changeRoleAction: null,
      checkRepeatAction: null,
      checkEmailAction: null,
      searchOwnersAction: null,
      ownerAction: null,
      removeMemberAction: null,
      removePhotoAction: null,
      handOverAction: null,
      keepCustomerAction: null,
      leaveAction: null,
      createCustomerAction: "customer",
      updateCustomerAction: null,
      eraseCustomerAction: "customerErase",
      createVehicleAction: "vehicle",
      updateVehicleAction: null,
      changeOwnerAction: "owner",
      checkPlateAction: null,
      makesAction: null,
      modelsAction: null,
      startReceptionAction: "reception",
      restartReceptionAction: "receptionRestart",
      saveStepAction: "receptionStep",
      dropConflictAction: null,
      discardDraftAction: null,
      receiveReceptionAction: "receptionReceive",
      correctReceptionAction: "receptionCorrect",
      setEstimateAction: "receptionEstimate",
      voidReceptionAction: "receptionVoid",
      moveOrderAction: "orderMove",
      assignOrderAction: "orderAssign",
      makeLinkAction: "receptionLink",
      revokeLinkAction: null,
      addLinkEmailAction: null,
      // A double tap sends one code: the database's one-a-minute limit answers the second (F2-J4).
      sendLinkCodeAction: null,
      confirmLinkCodeAction: null,
      leaveLinkAction: null,
      acceptReceiptAction: "receiptAccept",
      liveRefreshAction: null,
      // An answer is over the one its page showed, held by the database: a double tap answers once (F2-L).
      addEntryAction: null,
      matchEntryAction: null,
      plainEntryAction: null,
      reviewNameAction: null,
      restRightAction: null,
    });
  }, 60_000);
});

// A file that calls a one-time action sends the token its page rendered: without it the guard is off.
const ONCE_ACTIONS = [
  "requestPilot",
  "requestCode",
  "codeStep",
  "saveName",
  "registrationCode",
  "saveRegistrationName",
  "openRegisteredShop",
  "acceptPendingAction",
  "acceptAction",
  "inviteAction",
  "resendAction",
  "sendInvitation",
  "resendInvitationAction",
  "createCustomerAction",
  "eraseCustomerAction",
  "createVehicleAction",
  "changeOwnerAction",
  "startReceptionAction",
  "saveStepAction",
  "receiveReceptionAction",
  "correctReceptionAction",
  "setEstimateAction",
  "voidReceptionAction",
  "moveOrderAction",
  "assignOrderAction",
  "makeLinkAction",
  "acceptReceiptAction",
];
const callers = (dir: string): string[] =>
  (readdirSync(dir, { recursive: true }) as string[])
    .filter((f) => f.endsWith(".tsx"))
    .map((f) => join(dir, f));
const named = (action: string) => new RegExp(String.raw`\b${action}\b`);
const untokened = (files: Record<string, string>) =>
  Object.entries(files)
    .filter(
      ([, text]) =>
        ONCE_ACTIONS.some((a) => named(a).test(text)) &&
        !text.includes("formToken"),
    )
    .map(([f]) => f);

describe("every form of a one-time action", () => {
  it("the guardian catches a caller that sends no token", () => {
    expect(
      untokened({
        "a.tsx": "useActionState(staleSafe(openRegisteredShop), null)",
        "b.tsx": 'openRegisteredShop; <input name="formToken" />',
      }),
    ).toEqual(["a.tsx"]);
  });

  it("sends the token its page rendered", () => {
    const src = join(__dirname, "../../src");
    const files = Object.fromEntries(
      [...callers(join(src, "app")), ...callers(join(src, "features"))].map(
        (f) => [f, readFileSync(f, "utf8")],
      ),
    );
    expect(untokened(files)).toEqual([]);
    for (const action of ONCE_ACTIONS)
      expect(
        Object.values(files).some((t) => named(action).test(t)),
        action,
      ).toBe(true);
  });
});
