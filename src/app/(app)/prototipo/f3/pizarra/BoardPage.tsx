"use client";

import { CarProfile, Key } from "@phosphor-icons/react/dist/ssr";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { toast } from "@/components/ui/toast";
import { Board } from "../Board";
import { BASE, otNumber } from "../data";
import { Shell } from "../Shell";
import { isOffice, useActing, useDemo } from "../store";

export function BoardPage() {
  const { orders } = useDemo();
  const me = useActing(false);
  const gone = orders.filter((o) => o.state === "entregado");
  return (
    <Shell ids={[9, 10, 11, 12, 3, 2, 25]} wide>
      <div className="grid gap-6">
        <PageHeader
          title="La pizarra"
          aside={
            <>
              <p className="text-app-label font-bold text-ink-muted">
                Jueves, 14 de enero
              </p>
              {isOffice(me.role) && (
                <Button
                  size="lg"
                  className="hidden md:inline-flex"
                  onClick={() =>
                    toast.info(
                      "Recibir ya existe en la app: no es parte de F3.",
                    )
                  }
                >
                  <CarProfile aria-hidden="true" weight="bold" />
                  Recibir un vehículo
                </Button>
              )}
            </>
          }
        />
        <Board
          key={me.role}
          orders={orders}
          me={me.id}
          mechanic={!isOffice(me.role)}
          hrefOf={(o) => `${BASE}/ordenes/${o.n}`}
        />
        <p className="flex items-start gap-2 text-ink-muted">
          <Key
            aria-hidden="true"
            weight="bold"
            className="mt-0.5 size-5 shrink-0"
          />
          {gone.length
            ? `Entregadas en esta prueba: ${gone.map((o) => otNumber(o.n)).join(", ")}.`
            : "Las entregadas salen de la pizarra. Hoy: ninguna todavía."}
        </p>
      </div>
    </Shell>
  );
}
