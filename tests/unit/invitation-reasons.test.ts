import { describe, expect, it } from "vitest";
import {
  describeInvitation,
  unexpectedMessage,
} from "@/server/modules/shops/messages";

// The invitation page says what happened from a reason code: one heading and one message each.
describe("the invitation page's reasons", () => {
  it.each([
    [
      "not_found",
      "Enlace no encontrado",
      "Este enlace no existe. Revise que lo haya copiado completo.",
    ],
    [
      "replaced",
      "Hay un enlace más reciente",
      "Este enlace fue reemplazado por uno más reciente; revise su correo.",
    ],
    [
      "expired",
      "Enlace vencido",
      "Este enlace venció. Pida uno nuevo en su taller.",
    ],
    [
      "used",
      "Enlace ya usado",
      "Este enlace ya fue usado. Cada enlace sirve una sola vez.",
    ],
    ["revoked", "Enlace revocado", "Este enlace fue revocado por el taller."],
    [
      "wrong_account",
      "Invitación para otro correo",
      "Esta invitación es para otra dirección de correo. Entre con la cuenta que recibió el correo.",
    ],
    ["already_member", "Ya está adentro", "Usted ya es parte de este taller."],
    [
      "shop_gone",
      "El taller ya no existe",
      "El taller que le invitó ya no está en MechaBoard.",
    ],
    [
      "limit",
      "Ya tiene el máximo de talleres",
      "Usted ya tiene 3 talleres a su nombre, el máximo por ahora, así que no puede recibir otro a su nombre.",
    ],
  ] as const)("%s: %s", (reason, title, message) => {
    expect(describeInvitation(reason)).toEqual({ title, message });
  });

  it("another email's invitation never says which email", () => {
    expect(JSON.stringify(describeInvitation("wrong_account"))).not.toMatch(
      /@/,
    );
  });

  it("an unexpected failure gives its code, like every other one", () => {
    expect(unexpectedMessage("7F3K2Q")).toBe(
      "Algo salió mal. Si vuelve a pasar, escríbanos a contacto@mechaboard.com con el código 7F3K2Q.",
    );
  });
});
