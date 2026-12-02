// TS mirror of src/app/globals.css for non-CSS consumers (three.js, canvas). Kept in sync by tests/unit/tokens.test.ts.
export const color = {
  surface: "#f5f4ef",
  surfaceRaised: "#ffffff",
  surfaceSunken: "#e7e5dc",
  surfaceInverse: "#0d0d0b",
  ink: "#0d0d0b",
  inkMuted: "#46453f",
  accent: "#ffd000",
  heat: "#ff4a12",
  success: "#0b7a3a",
  danger: "#c4122f",
} as const;

// The corners global-error draws without the stylesheet (it may be what failed).
export const radius = {
  control: "4px",
  panel: "0.5rem",
} as const;

// three.js material colours for the landing's 3D look.
export const material = {
  glow: color.heat,
  // The part under discussion glows in C's yellow, never a salmon red.
  highlight: color.accent,
} as const;

export const ORDER_STATES = [
  "recibido",
  "diagnostico",
  "aprobacion",
  "reparacion",
  "listo",
  "entregado",
] as const;
export type OrderState = (typeof ORDER_STATES)[number];
