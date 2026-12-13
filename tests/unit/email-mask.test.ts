import { describe, expect, it } from "vitest";
import { maskEmail } from "@/lib/email-mask";

// The address a link shows: its first letter and its domain, as the database's app.mask_email.
describe("maskEmail", () => {
  it.each([
    ["marta.nunez@example.com", "m•••@example.com"],
    ["Ñandu@Taller.cr", "ñ•••@taller.cr"],
    ["  c@yahoo.com ", "c•••@yahoo.com"],
  ])("%s reads %s", (address, shown) => {
    expect(maskEmail(address)).toBe(shown);
  });

  it("shows nothing of something that is not an address", () => {
    expect(maskEmail("sin-arroba")).toBe("•••");
    expect(maskEmail("@gmail.com")).toBe("•••");
  });
});
