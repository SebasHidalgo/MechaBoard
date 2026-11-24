// Money is stored as integer céntimos. One display convention: ₡104.412 / ₡104.412,50.

const group = (n: bigint) => n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".");

function assertInt(value: number, name: string) {
  if (!Number.isSafeInteger(value)) {
    throw new TypeError(`${name} must be a safe integer, got ${value}`);
  }
}

// ₡ + dot thousands; ",cc" only when céntimos are non-zero.
export function formatColones(centimos: number): string {
  assertInt(centimos, "centimos");
  const neg = centimos < 0;
  const abs = BigInt(Math.abs(centimos));
  const whole = abs / 100n;
  const cents = abs % 100n;
  const tail = cents === 0n ? "" : `,${cents.toString().padStart(2, "0")}`;
  return `${neg ? "−" : ""}₡${group(whole)}${tail}`;
}

// Rounds céntimos to the nearest whole colón (half away from zero), then formats.
export function formatColonesRounded(centimos: number): string {
  assertInt(centimos, "centimos");
  const sign = centimos < 0 ? -1 : 1;
  const whole = Math.round(Math.abs(centimos) / 100) * sign;
  return formatColones(whole * 100 || 0);
}

export function toCentimos(colones: number): number {
  assertInt(colones, "colones");
  return colones * 100;
}

// For amounts kept in whole colones (prices, plans).
export function formatWholeColones(colones: number): string {
  return formatColones(toCentimos(colones));
}
