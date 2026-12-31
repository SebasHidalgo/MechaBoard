"use client";

import { BASE } from "../../data";
import { OrderView } from "../../OrderView";
import { Shell } from "../../Shell";
import { useActing, useDemo } from "../../store";

// The decisions that show on an order, by where it is.
const HERE = {
  recibido: [2, 10, 16, 4],
  diagnostico: [13, 14, 15, 4],
  aprobacion: [5, 15, 4, 12],
  reparacion: [4, 6, 13, 14, 22],
  listo: [7, 24, 22, 27],
  entregado: [7, 25, 27],
} as const;

export function ShopOrder({ n }: { n: number }) {
  const o = useDemo().orders.find((x) => x.n === n)!;
  const me = useActing(false);
  return (
    <Shell ids={[...HERE[o.state], 1, 21]}>
      <OrderView
        n={n}
        me={me}
        back={{ href: `${BASE}/pizarra`, label: "La pizarra" }}
      />
    </Shell>
  );
}
