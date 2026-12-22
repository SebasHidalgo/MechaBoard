import { randomInt } from "node:crypto";

// What a shop or a table holds once, never the same twice in a run: counted, since a random draw repeats one now and then (tests/unit/unique.test.ts).
function counter(size: number, start = randomInt(size), step = 1) {
  let n = start;
  return () => (n = (n + step) % size);
}
// Steps of the golden ratio, coprime with ten: neighbours share no first digits either, so a search by prefix finds its own.
const digits = (width: number) => {
  const size = 10 ** width;
  const next = counter(size, randomInt(size), Math.floor(size * 0.618033) | 1);
  return () => String(next()).padStart(width, "0");
};

const seven = digits(7);
/** A mobile of eight digits, 8…, as typed; `+506${mobile()}` as stored. */
export const mobile = () => `8${seven()}`;
/** A landline of eight digits, 2…. */
export const landline = () => `2${seven()}`;
const eight = digits(8);
/** A cédula física's nine digits. */
export const fisica = () => `1${eight()}`;
/** Six digits; their last three or four, for a shorter one, differ within a run's thousand too. */
export const serial = digits(6);
/** A cédula jurídica's ten digits. */
export const juridica = () => `3101${serial()}`;
/** A plate: the letters given and six digits. */
export const plateOf = (letters: string) => `${letters}${serial()}`;

const count = counter(1_000_000, 0);
/** Digits for an email or a name no other run has used. */
export const stamp = () => `${Date.now()}${count()}`;

// Ten a second of the clock: none comes back within the hour its tries count.
const host = counter(2 ** 20, Math.floor(Date.now() / 100) % 2 ** 20);
/** An address of its own for each visit whose tries are limited; a run with several workers gives each its own million (test.info().parallelIndex). */
export function testIp(worker = 0) {
  const n = host();
  return `10.${(worker % 16) * 16 + (n >> 16)}.${(n >> 8) & 255}.${n & 255}`;
}
