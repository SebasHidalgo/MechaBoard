import { describe, expect, it } from "vitest";
import { refusalToast } from "@/lib/answer";
import {
  BusyError,
  InviteEmailError,
  InviteLimitError,
  LastOwnerError,
  NotMemberError,
  RoleChangedError,
} from "@/server/db";
import { RowChangedError } from "@/server/modules/shops/members";
import { toneOf } from "@/server/modules/shops/messages";

// The messages rule: a field's problem stays at the field; any other refusal is a toast.
describe("a refusal's place", () => {
  const fields = ["name", "phone"];

  it("shows nothing as a toast before an answer, or after a success", () => {
    expect(refusalToast(null, fields)).toBeNull();
    expect(refusalToast({ ok: true, data: null }, fields)).toBeNull();
  });

  it("leaves a problem with one of the form's fields at that field", () => {
    expect(
      refusalToast(
        {
          ok: false,
          error: "Escriba los 8 dígitos de su teléfono, o déjelo vacío.",
          fieldErrors: {
            phone: "Escriba los 8 dígitos de su teléfono, o déjelo vacío.",
          },
        },
        fields,
      ),
    ).toBeNull();
  });

  it("toasts a problem with a field the person cannot see", () => {
    expect(
      refusalToast(
        {
          ok: false,
          error: "No pudimos guardar el cambio. Intente de nuevo.",
          fieldErrors: {
            roleForm: "No pudimos guardar el cambio. Intente de nuevo.",
          },
        },
        fields,
      ),
    ).toEqual({
      variant: "error",
      text: "No pudimos guardar el cambio. Intente de nuevo.",
    });
  });

  it("toasts a refusal that names no field, as an error unless it says otherwise", () => {
    expect(
      refusalToast({ ok: false, error: "Algo salió mal." }, fields),
    ).toEqual({ variant: "error", text: "Algo salió mal." });
    expect(
      refusalToast(
        { ok: false, error: "El taller está ocupado.", tone: "warning" },
        fields,
      ),
    ).toEqual({ variant: "warning", text: "El taller está ocupado." });
  });

  it("toasts a page from an older version as a warning with a reload", () => {
    expect(
      refusalToast(
        { ok: false, error: "Hay una versión nueva.", stale: true },
        fields,
      ),
    ).toEqual({
      variant: "warning",
      text: "Hay una versión nueva.",
      reload: true,
    });
  });
});

describe("a refusal's tone", () => {
  it.each([
    [new BusyError(), "warning"],
    [new RoleChangedError(), "warning"],
    [new NotMemberError(), "warning"],
    [new RowChangedError({ row: "member", now: "gone" }), "info"],
    [new InviteEmailError("limit"), "warning"],
    [new InviteLimitError("open"), "warning"],
    [new InviteLimitError("hourly"), "warning"],
    [new LastOwnerError(), undefined],
    [new Error("x"), undefined],
  ])("%s → %s", (error, tone) => {
    expect(toneOf(error)).toBe(tone);
  });
});
