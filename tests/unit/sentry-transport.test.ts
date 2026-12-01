import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createServer } from "node:net";
import type { AddressInfo } from "node:net";
import { PrismaPg } from "@prisma/adapter-pg";
import * as Sentry from "@sentry/nextjs";
import { PrismaClient } from "@/generated/prisma/client";
import { pgSettings } from "@/lib/db-tls.mjs";

// The server's Sentry with its transport mocked: one thrown error, one event, its tags, nothing personal.
const sent: string[] = [];
const transport = (options: Parameters<typeof Sentry.createTransport>[0]) =>
  Sentry.createTransport(options, async (request) => {
    sent.push(
      typeof request.body === "string"
        ? request.body
        : new TextDecoder().decode(request.body),
    );
    return { statusCode: 200 };
  });

const PERSON = "4b1f6c0e-6b7a-4f7e-9d0a-2f3c4d5e6f70";
const SHOP = "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d";
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/server/auth/session", () => ({
  currentUser: async () => ({ id: PERSON }),
  requireShopSession: async () => ({
    ctx: { profileId: PERSON, shopId: SHOP, role: "owner" },
  }),
}));

const { startSentry } = await import("@/server/monitoring");
const { shopAction } = await import("@/server/actions/build");
const { z } = await import("zod");
const { logFailure, logUnexpected } = await import("@/server/log");
const { onRequestError } = await import("@/instrumentation");
const { BusyError } = await import("@/server/db");

const DSN = "https://public@o1.ingest.us.sentry.io/1";
const events = () =>
  sent.flatMap((body) =>
    body
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l) as Record<string, unknown>)
      .filter((l) => "event_id" in l && "level" in l),
  );

beforeEach(() => {
  sent.length = 0;
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(async () => {
  await Sentry.close();
  vi.restoreAllMocks();
});

describe("Sentry on the server", () => {
  it("an unexpected failure is one event, tagged with the id the person sees, and nothing personal", async () => {
    expect(
      startSentry(
        { NEXT_PUBLIC_SENTRY_DSN: DSN, VERCEL_ENV: "production" },
        transport,
      ),
    ).toBe(true);
    const id = logUnexpected(
      "action.failed",
      new Error(
        "no shop for ana.perez@example.com at 8123-4567 from 190.10.20.30",
      ),
      { kind: "shop" },
      {
        profileId: "4b1f6c0e-6b7a-4f7e-9d0a-2f3c4d5e6f70",
        shopId: "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d",
      },
    );
    await Sentry.flush(2000);
    const [event, ...more] = events();
    expect(more).toEqual([]);
    expect(event.environment).toBe("production");
    expect(event.tags).toMatchObject({
      error_id: id,
      event: "action.failed",
      shop: "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d",
    });
    expect(event.user).toEqual({ id: "4b1f6c0e-6b7a-4f7e-9d0a-2f3c4d5e6f70" });
    expect(event).not.toHaveProperty("server_name");
    const all = sent.join("\n");
    for (const personal of [
      "ana.perez@example.com",
      "8123-4567",
      "190.10.20.30",
    ])
      expect(all).not.toContain(personal);
  });

  it("a failing shop action names the person by id and the shop as a tag", async () => {
    startSentry(
      { NEXT_PUBLIC_SENTRY_DSN: DSN, VERCEL_ENV: "production" },
      transport,
    );
    const failing = shopAction({ schema: z.object({}) }, async () => {
      throw new Error("boom");
    });
    const form = new FormData();
    form.set("shopId", SHOP);
    expect(await failing(form)).toMatchObject({ ok: false });
    await Sentry.flush(2000);
    const [event] = events();
    expect(event.user).toEqual({ id: PERSON });
    expect(event.tags).toMatchObject({ shop: SHOP, event: "action.failed" });
  });

  it("a page that fails is one event with Next's digest as a tag, and no request data", async () => {
    startSentry(
      { NEXT_PUBLIC_SENTRY_DSN: DSN, VERCEL_ENV: "production" },
      transport,
    );
    const err = Object.assign(new Error("render failed"), {
      digest: "2093815731",
    });
    await onRequestError(
      err,
      {
        path: "/app?email=ana.perez@example.com",
        method: "GET",
        headers: {
          cookie: "sb-x-auth-token=secreto",
          "x-forwarded-for": "190.10.20.30",
        },
      },
      {
        routerKind: "App Router",
        routePath: "/app",
        routeType: "render",
        renderSource: "react-server-components",
        revalidateReason: undefined,
      },
    );
    await Sentry.flush(2000);
    const [event, ...more] = events();
    expect(more).toEqual([]);
    expect(event.tags).toMatchObject({ digest: "2093815731" });
    const all = sent.join("\n");
    for (const personal of ["ana.perez@example.com", "secreto", "190.10.20.30"])
      expect(all).not.toContain(personal);
  });

  it("a failure the logs name is one event, tagged with its name", async () => {
    startSentry(
      { NEXT_PUBLIC_SENTRY_DSN: DSN, VERCEL_ENV: "preview" },
      transport,
    );
    logFailure("db.unsafe_connection", { role: "postgres" });
    await Sentry.flush(2000);
    const [event, ...more] = events();
    expect(more).toEqual([]);
    expect(event.environment).toBe("preview");
    expect(event.tags).toMatchObject({ event: "db.unsafe_connection" });
  });

  it("a hosted database's TLS failing, as the app's own client reports it, is tagged db.tls", async () => {
    startSentry(
      { NEXT_PUBLIC_SENTRY_DSN: DSN, VERCEL_ENV: "production" },
      transport,
    );
    // A server that answers the TLS request with "no": pg's own TLS error, through Prisma's adapter.
    const server = createServer((s) => s.once("data", () => s.end("N")));
    await new Promise<void>((done) => server.listen(0, "127.0.0.2", done));
    const { port } = server.address() as AddressInfo;
    const prisma = new PrismaClient({
      adapter: new PrismaPg(
        pgSettings(`postgresql://u:p@127.0.0.2:${port}/postgres`),
      ),
    });
    // A fresh failure each time: Sentry never sends the same error object twice.
    const failure = () => prisma.$queryRaw`SELECT 1`.catch((e: unknown) => e);
    logUnexpected("action.failed", await failure());
    logUnexpected(
      "action.failed",
      new BusyError("x", { cause: await failure() }),
    );
    const rendering = await failure();
    await new Promise((done) => server.close(done));
    await onRequestError(
      rendering,
      { path: "/app", method: "GET", headers: {} },
      {
        routerKind: "App Router",
        routePath: "/app",
        routeType: "render",
        renderSource: "react-server-components",
        revalidateReason: undefined,
      },
    );
    await Sentry.flush(2000);
    expect(
      events().map((e) => (e.tags as Record<string, string>).failure),
    ).toEqual(["db.tls", "db.tls", "db.tls"]);
    expect(sent.join("\n")).toContain("TlsConnectionError");
  });

  it("a database error goes by its facts, never its message, which holds the row's values", async () => {
    startSentry(
      { NEXT_PUBLIC_SENTRY_DSN: DSN, VERCEL_ENV: "production" },
      transport,
    );
    const row = "Taller Doña Ana Quesada";
    const db = Object.assign(
      new Error(`Invalid invocation: duplicate key, Key (name)=(${row})`),
      {
        code: "P2002",
        meta: {
          driverAdapterError: {
            cause: {
              originalCode: "23505",
              originalMessage: `duplicate key value violates unique constraint "shops_name_key", Key (name)=(${row})`,
              kind: "UniqueConstraintViolation",
              constraint: { index: "shops_name_key" },
            },
          },
        },
      },
    );
    logUnexpected("action.failed", new Error("saving failed", { cause: db }));
    await onRequestError(
      db,
      { path: "/app", method: "GET", headers: {} },
      {
        routerKind: "App Router",
        routePath: "/app",
        routeType: "render",
        renderSource: "react-server-components",
        revalidateReason: undefined,
      },
    );
    await Sentry.flush(2000);
    expect(events()).toHaveLength(2);
    const all = sent.join("\n");
    expect(all).not.toContain("Ana Quesada");
    expect(all).toContain("23505");
    expect(all).toContain("shops_name_key");
  });

  it("keeps no session for the process, nor counts of what it dropped", () => {
    startSentry(
      { NEXT_PUBLIC_SENTRY_DSN: DSN, VERCEL_ENV: "production" },
      transport,
    );
    const options = Sentry.getClient()!.getOptions();
    expect(options.integrations.map((i) => i.name)).not.toContain(
      "ProcessSession",
    );
    expect(options.integrations.map((i) => i.name)).toContain("Http");
    expect(options.sendClientReports).toBe(false);
  });

  it.each([
    [{ VERCEL_ENV: "production" }],
    [{ NEXT_PUBLIC_SENTRY_DSN: DSN }],
    [{ NEXT_PUBLIC_SENTRY_DSN: DSN, VERCEL_ENV: "development" }],
  ])("sends nothing without a DSN, or off Vercel: %j", async (env) => {
    expect(startSentry(env, transport)).toBe(false);
    logUnexpected("action.failed", new Error("boom"));
    logFailure("db.unsafe_connection");
    await Sentry.flush(500);
    expect(sent).toEqual([]);
  });
});
