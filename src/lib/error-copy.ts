import { brand } from "@/lib/brand";

// The words of both error screens (src/app/error.tsx and global-error.tsx).
export const ERROR_COPY = {
  title: "No pudimos mostrar esta página",
  lead: (withCode: boolean) =>
    `Fue un error de nuestro lado, no suyo. Intente de nuevo; si sigue pasando, escríbanos a ${brand.email}${withCode ? " con el código de abajo." : "."}`,
  code: "Código del error:",
  retry: "Intentar de nuevo",
  home: "Ir al inicio",
} as const;

// The tab's title on both: they cannot export metadata, so React's <title> sets it.
export const ERROR_TITLE = `Error · ${brand.name}`;

// /dev/error-global's digest: error.tsx passes it on, so the e2e reaches the global screen.
export const ESCALATE_DIGEST = "mechaboard-global-error";
