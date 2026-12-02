import type { Page } from "@playwright/test";

// A toast in the "Avisos" region (src/components/ui/toast.tsx); `variant` tells warning from error.
export const toast = (
  page: Page,
  kind: "status" | "alert",
  text: string | RegExp,
  variant?: "success" | "info" | "warning" | "error",
) => {
  const found = page
    .getByRole("region", { name: "Avisos" })
    .getByRole(kind)
    .filter({ hasText: text });
  return variant
    ? found.and(page.locator(`[data-variant="${variant}"]`))
    : found;
};
