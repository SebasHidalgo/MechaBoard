import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import auth from "../../supabase/auth/config.json";
import {
  CODE_SECONDS,
  codeCookie,
  codeRefusal,
  heldCode,
  holdCode,
  RESEND_AFTER,
  resendWait,
} from "@/server/auth/code-step";
import { refusedByHook } from "@/server/auth/rules";

// Each way a code fails is told apart by Auth's error code, never its text.
describe("the code step", () => {
  it("Auth itself waits the same minute between codes as «Otro código»", () => {
    expect(auth.email.min_seconds_between_codes).toBe(RESEND_AFTER);
  });

  it("the cookie lives exactly as long as Auth's code", () => {
    expect(CODE_SECONDS).toBe(auth.email.otp_expiry_seconds);
    const c = codeCookie(
      new Headers({ host: "www.mechaboard.com", "x-forwarded-proto": "https" }),
    );
    expect(c).toMatchObject({
      httpOnly: true,
      sameSite: "lax",
      secure: true,
      maxAge: CODE_SECONDS,
      path: "/entrar",
    });
  });

  it("marks a code asked from a shop invitation's link, so its page shows the address masked", () => {
    expect(heldCode(holdCode("ana@example.com", 1_000, true))).toEqual({
      email: "ana@example.com",
      sentAt: 1_000,
      masked: true,
    });
  });

  it("keeps an invitation's address unreadable in the cookie: whoever holds the link sees it only masked", () => {
    const value = holdCode("ana@example.com", 1_000, true);
    expect(Buffer.from(value, "base64url").toString("latin1")).not.toContain(
      "ana@",
    );
    expect(
      Buffer.from(value.slice(2), "base64url").toString("latin1"),
    ).not.toContain("ana@");
    const tampered = value.slice(0, -2) + (value.endsWith("A") ? "BB" : "AA");
    expect(heldCode(tampered)).toBeNull();
  });

  it("holds the address and when the code went out, and refuses anything else", () => {
    const value = holdCode("ana@example.com", 1_000);
    expect(value).not.toContain("ana@example.com");
    expect(heldCode(value)).toEqual({
      email: "ana@example.com",
      sentAt: 1_000,
    });
    for (const bad of [
      undefined,
      "",
      "x",
      Buffer.from('{"email":"no"}').toString("base64url"),
    ])
      expect(heldCode(bad)).toBeNull();
  });

  it("a wrong code, while the code still lives", () => {
    expect(codeRefusal("otp_expired", 0, 60_000)).toEqual({
      reason: "wrong_code",
      message: "Ese código no es correcto. Revíselo o pida otro.",
    });
  });

  it("an expired code: Auth gives the same code, the time it went out tells them apart", () => {
    expect(codeRefusal("otp_expired", 0, CODE_SECONDS * 1000)).toEqual({
      reason: "expired_code",
      message: "Ese código venció. Pida uno nuevo.",
    });
  });

  it("too many tries", () => {
    expect(codeRefusal("over_request_rate_limit", 0, 1)).toEqual({
      reason: "too_many_tries",
      message:
        "Demasiados intentos seguidos. Espere unos minutos y vuelva a probar.",
    });
  });

  it("too many codes asked for", () => {
    expect(codeRefusal("over_email_send_rate_limit", 0, 1)).toEqual({
      reason: "too_many_codes",
      message:
        "Ya pedimos varios códigos. Espere un minuto y vuelva a intentarlo.",
    });
  });

  it("'Otro código' waits a minute from the send, counted on the server", () => {
    expect(resendWait(0, 0)).toBe(60);
    expect(resendWait(0, 59_001)).toBe(1);
    expect(resendWait(0, 60_000)).toBe(0);
    expect(resendWait(0, 3_600_000)).toBe(0);
  });

  it("anything else is not explained", () => {
    expect(codeRefusal("unexpected_failure", 0, 1)).toBeNull();
    expect(codeRefusal(undefined, 0, 1)).toBeNull();
  });
});

// Invitations found by address trust Auth's verified address (amendment 4), so Auth confirms every address.
describe("Auth's settings", () => {
  it("keep email confirmation on, and the sync script pins it", () => {
    expect(auth.email.confirm_email).toBe(true);
    expect(readFileSync("tools/auth/sync.mjs", "utf8")).toContain(
      "mailer_autoconfirm: !cfg.email.confirm_email,",
    );
  });

  // The local stack is set up like the hosted project (supabase/config.jsonc), comments aside.
  const local = readFileSync("supabase/config.jsonc", "utf8")
    .split("\n")
    .filter((l) => !l.trim().startsWith("//"))
    .join("\n");
  const emailSection = local.slice(
    local.indexOf('"email": {'),
    local.indexOf('"sms": {'),
  );

  it("confirm every address on the local stack too", () => {
    expect(emailSection).toMatch(/"enable_confirmations":\s*true/);
  });

  it("run our Before User Created hook, hosted (the sync script pins it) and on the local stack", () => {
    const hook = {
      enabled: true,
      uri: "pg-functions://postgres/app/before_user_created",
    };
    expect(auth.hooks.before_user_created).toEqual(hook);
    const sync = readFileSync("tools/auth/sync.mjs", "utf8");
    expect(sync).toContain(
      "hook_before_user_created_enabled: cfg.hooks.before_user_created.enabled,",
    );
    expect(sync).toContain(
      "hook_before_user_created_uri: cfg.hooks.before_user_created.uri,",
    );
    expect(local).toMatch(
      /"before_user_created":\s*\{\s*"enabled":\s*true,\s*"uri":\s*"pg-functions:\/\/postgres\/app\/before_user_created"/,
    );
  });

  it("refuse with the message the callback knows", () => {
    const message = /'message', '([^']+)'/.exec(
      readFileSync("prisma/sql/bootstrap.sql", "utf8"),
    )?.[1];
    expect(message).toMatch(/invitación/);
    const answer = (error_description: string) =>
      refusedByHook(
        new URLSearchParams({ error: "access_denied", error_description }),
      );
    expect(answer(message!)).toBe(true);
    expect(answer("Something else")).toBe(false);
  });
});
