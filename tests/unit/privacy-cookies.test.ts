import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import Privacidad from "@/app/(marketing)/privacidad/page";
import { PRIVACY } from "@/lib/pilot";
import { CODE_COOKIE } from "@/server/auth/code-step";
import { SHOP_COOKIE } from "@/server/auth/session";

// Every cookie the app sets is named on /privacidad, with what it is for and how long it lasts.
describe("/privacidad", () => {
  const html = renderToStaticMarkup(Privacidad());

  it.each([SHOP_COOKIE, CODE_COOKIE, "-auth-token"])("names %s", (name) => {
    expect(html).toContain(name);
  });

  it("is version 1.2", () => {
    expect(PRIVACY).toEqual({
      version: "1.2",
      date: "27 de noviembre de 2026",
    });
  });
});
