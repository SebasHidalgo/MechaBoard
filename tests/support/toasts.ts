import type { Page } from "@playwright/test";

// A toast, never a box on the page: inside the "Avisos" region (src/components/ui/toast.tsx).
export const toast = (
  page: Page,
  kind: "status" | "alert",
  text: string | RegExp,
) =>
  page
    .getByRole("region", { name: "Avisos" })
    .getByRole(kind)
    .filter({ hasText: text });
