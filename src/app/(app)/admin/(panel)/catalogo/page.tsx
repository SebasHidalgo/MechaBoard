import { Books } from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";
import { connection } from "next/server";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { adminSession, adminTitle } from "@/server/modules/admin/access";
import {
  catalogCounts,
  TYPED_MOST,
  typedText,
} from "@/server/modules/admin/catalog";
import { Empty } from "../parts";
import { CatalogHead } from "./CatalogHead";
import { Group } from "./parts";
import { times, typedWith, typeName } from "./words";

export const generateMetadata = adminTitle({
  title: "Catálogo",
});

export const instant = false;

// What the shops typed as «Otra marca» or «Otro modelo», by type and text, the most typed first; never which shop.
export default async function Page() {
  await connection();
  const gate = await adminSession();
  if (!gate.ok) return null;
  const counts = await catalogCounts(gate.ctx);
  const types = Map.groupBy(
    counts.undecided.slice(0, TYPED_MOST),
    (e) => e.type,
  );
  return (
    <div className="grid gap-8 md:gap-10">
      <CatalogHead
        here="Por decidir"
        lead="Las marcas y los modelos que los talleres escribieron a mano porque el catálogo no los tenía. No dice cuál taller los escribió."
        counts={counts}
      />
      {counts.undecided.length > TYPED_MOST && (
        <Notice>
          Aquí están los {TYPED_MOST} más escritos. Al decidirlos aparecen los
          demás.
        </Notice>
      )}
      {[...types].map(([type, list]) => (
        <Group key={type} title={typeName(type)} count={list.length}>
          {list.map((e) => (
            <li
              key={e.entry}
              className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-3 sm:px-5"
            >
              <div className="min-w-0">
                <p className="font-bold">{typedText(e)}</p>
                <p className="numeric text-app-label text-ink-muted">
                  {times(e.seen)}, {typedWith(e)}
                </p>
              </div>
              <Button asChild variant="outline" size="sm">
                <Link
                  href={`/admin/catalogo/${e.entry}`}
                  aria-label={`Decidir: ${typedText(e)}`}
                >
                  Decidir
                </Link>
              </Button>
            </li>
          ))}
        </Group>
      ))}
      {!counts.undecided.length && (
        <Empty icon={Books}>
          No hay nada por decidir. Lo que un taller escriba a mano aparece aquí.
        </Empty>
      )}
    </div>
  );
}
