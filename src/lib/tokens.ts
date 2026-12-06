// TS mirror of src/app/globals.css for what draws without the stylesheet (global-error, emails). Kept in sync by tests/unit/tokens.test.ts.
export const color = {
  surface: "#efe7d8",
  surfaceRaised: "#ffffff",
  surfacePaper: "#fbf8f2",
  ink: "#15110e",
  inkMuted: "#4a4039",
  accent: "#ff4a1c",
  danger: "#a1122e",
} as const;

// The corners global-error and the emails draw without the stylesheet.
export const radius = {
  control: "0.875rem",
  panel: "1.25rem",
  pill: "9999px",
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
