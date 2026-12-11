// WCAG 2.x contrast ratio between two #rrggbb colours.
function luminance(hex: string) {
  let h = hex.trim().slice(1);
  if (h.length === 3) h = [...h].map((c) => c + c).join("");
  const n = parseInt(h, 16);
  const [r, g, b] = [16, 8, 0].map((s) => {
    const c = ((n >> s) & 255) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(a: string, b: string) {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

// [text or part, background, AA minimum]: 4.5 text, 3 large text and UI parts.
export const CONTRAST_PAIRS: [string, string, number][] = [
  ["--color-ink", "--color-surface", 4.5],
  ["--color-ink", "--color-surface-raised", 4.5],
  ["--color-ink", "--color-surface-paper", 4.5],
  ["--color-ink", "--color-surface-sunken", 4.5],
  ["--color-ink-muted", "--color-surface", 4.5],
  ["--color-ink-muted", "--color-surface-raised", 4.5],
  ["--color-ink-muted", "--color-surface-paper", 4.5],
  ["--color-ink-muted", "--color-surface-sunken", 4.5],
  ["--color-ink-muted", "--color-warning-soft", 4.5],
  ["--color-ink-muted", "--color-danger-soft", 4.5],
  ["--color-ink-muted", "--color-success-soft", 4.5],
  ["--color-ink-placeholder", "--color-surface-raised", 4.5],
  ["--color-ink-placeholder", "--color-danger-soft", 4.5],
  ["--color-accent-ink", "--color-accent", 4.5],
  ["--color-accent-ink", "--color-accent-hover", 4.5],
  ["--color-accent-ink", "--color-accent-press", 4.5],
  ["--color-ink-inverse", "--color-surface-inverse", 4.5],
  ["--color-ink-inverse", "--color-surface-inverse-hover", 4.5],
  ["--color-ink-inverse-muted", "--color-surface-inverse", 4.5],
  ["--color-accent", "--color-surface-inverse", 4.5],
  ["--color-border-field", "--color-surface-raised", 3],
  ["--color-success", "--color-surface-raised", 4.5],
  ["--color-success", "--color-surface", 4.5],
  ["--color-success", "--color-success-soft", 4.5],
  ["--color-success-ink", "--color-success", 4.5],
  ["--color-warning", "--color-surface-raised", 4.5],
  ["--color-warning", "--color-warning-soft", 4.5],
  ["--color-warning-ink", "--color-warning", 4.5],
  ["--color-danger", "--color-surface-raised", 4.5],
  ["--color-danger", "--color-surface", 4.5],
  ["--color-danger", "--color-danger-soft", 4.5],
  ["--color-danger-ink", "--color-danger", 4.5],
  ["--color-focus", "--color-surface", 3],
  ["--color-focus", "--color-surface-raised", 3],
  ["--color-focus", "--color-accent", 3],
  ["--color-focus-inverse", "--color-surface-inverse", 3],
  ["--color-border-strong", "--color-surface", 3],
  ["--color-border-strong", "--color-accent", 3],
  ["--color-state-recibido-ink", "--color-state-recibido", 4.5],
  ["--color-state-diagnostico-ink", "--color-state-diagnostico", 4.5],
  ["--color-state-aprobacion-ink", "--color-state-aprobacion", 4.5],
  ["--color-state-reparacion-ink", "--color-state-reparacion", 4.5],
  ["--color-state-listo-ink", "--color-state-listo", 4.5],
  ["--color-state-entregado-ink", "--color-state-entregado", 4.5],
];
