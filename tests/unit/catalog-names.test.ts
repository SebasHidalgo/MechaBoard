import { expect, it } from "vitest";
import { confirms } from "../../tools/catalog/inputs.mjs";

// What counts as a second source for a catalog's name (docs/f2.md, "The catalog").
it.each([
  ["Toyota", "Hilux", ["Toyota Hilux"], true],
  ["Honda", "XR250", ["XR250R"], true],
  ["Kawasaki", "Bayou", ["Bayou 300"], true],
  ["BMW", "Serie 3", ["3 Series"], true],
  ["Mercedes-Benz", "Clase C", ["Mercedes-Benz C-Class"], true],
  ["Citroën", "C4", ["CITROEN C4"], true],
  ["Yamaha", "R3", ["YZF-R3"], true],
  ["Triumph", "Bobber", ["Bonneville Bobber"], true],
  ["Neta", "S", ["Neta S"], true],
  // Another model that only starts the same.
  ["Yamaha", "MT10", ["MT100"], false],
  ["Ducati", "Monster", ["Monsters Inc"], false],
  ["Honda", "X", ["X4"], false],
  ["Neta", "S", ["Neta GT S"], false],
  ["Katana", "SMX", [], false],
] as const)("%s «%s» named %j: %s", (make, model, named, answer) => {
  expect(confirms(make, model, [...named])).toBe(answer);
});
