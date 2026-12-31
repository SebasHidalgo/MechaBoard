import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server";
import { NextRequest } from "next/server";
import { afterEach, expect, it, vi } from "vitest";
import { config, proxy } from "@/proxy";

// F3's throwaway prototype (branch propuesta-f3), driven through the real proxy.
const PAGES = [
  "/prototipo",
  "/prototipo/f3",
  "/prototipo/f3/pizarra",
  "/prototipo/f3/ordenes/142/asignar",
  "/prototipo/f3/taller/entrar/tono",
];
const visit = (path: string) =>
  proxy(new NextRequest(new URL(path, "http://127.0.0.1:3000")));

afterEach(() => vi.unstubAllEnvs());

it("answers 404 in production, whatever the dev flag says", async () => {
  vi.stubEnv("VERCEL_ENV", "production");
  vi.stubEnv("ENABLE_DEV_ROUTES", "1");
  for (const p of PAGES) {
    expect(unstable_doesMiddlewareMatch({ config, url: p }), p).toBe(true);
    const r = await visit(p);
    expect(r.status, p).toBe(404);
    expect(r.headers.get("x-middleware-rewrite"), p).toMatch(
      /\/_dev-route-off$/,
    );
  }
});

it("is open on a preview", async () => {
  vi.stubEnv("VERCEL_ENV", "preview");
  for (const p of PAGES) expect((await visit(p)).status, p).toBe(200);
});
