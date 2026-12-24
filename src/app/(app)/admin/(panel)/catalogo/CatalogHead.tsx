import { PageHeader } from "@/components/ui/page-header";
import type { CatalogCounts } from "@/server/modules/admin/catalog";
import { namesHref } from "../../catalog-hrefs";
import { Parts } from "../parts";

// Catálogo's head: its three parts, each with how many it holds.
export function CatalogHead({
  here,
  lead,
  counts,
}: {
  here: "Por decidir" | "Nombres" | "Decididos";
  lead: string;
  counts: CatalogCounts;
}) {
  return (
    <PageHeader
      title="Catálogo"
      lead={lead}
      aside={
        <Parts
          label="Partes del catálogo"
          items={[
            {
              href: "/admin/catalogo",
              label: "Por decidir",
              value: counts.undecided.length,
            },
            {
              href: counts.names.first
                ? namesHref(counts.names.first)
                : "/admin/catalogo/nombres",
              label: "Nombres",
              value: counts.names.left,
            },
            {
              href: "/admin/catalogo/decididos",
              label: "Decididos",
              value: counts.decided.length,
            },
          ].map((p) => ({ ...p, current: p.label === here }))}
        />
      }
    />
  );
}
