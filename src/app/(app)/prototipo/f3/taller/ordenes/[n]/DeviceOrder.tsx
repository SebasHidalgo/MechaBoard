"use client";

import { BASE } from "../../../data";
import { DeviceShell } from "../../../DeviceShell";
import { OrderView } from "../../../OrderView";
import { useActing } from "../../../store";

export function DeviceOrder({ n }: { n: number }) {
  const me = useActing(true);
  return (
    <DeviceShell ids={[21, 4, 13, 15, 6, 22]} inside>
      <OrderView
        n={n}
        me={me}
        back={{ href: `${BASE}/taller/mio`, label: "Lo suyo" }}
      />
    </DeviceShell>
  );
}
