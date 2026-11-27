import { brand } from "@/lib/brand";

// The words of both error screens (src/app/error.tsx and global-error.tsx).
export const ERROR_COPY = {
  eyebrow: `Algo falló · ${brand.name}`,
  title: "No pudimos mostrar esta página",
  lead: (withCode: boolean) =>
    `Fue un error de nuestro lado, no suyo. Intente de nuevo; si sigue pasando, escríbanos a ${brand.email}${withCode ? " con el código de abajo." : "."}`,
  code: "Código del error:",
  retry: "Intentar de nuevo",
  reload: "Recargar la página",
} as const;

// The digest of the error /dev/error-global throws: error.tsx passes it on, so the e2e reaches
// the global screen the way a failing root layout would.
export const ESCALATE_DIGEST = "mechaboard-global-error";
