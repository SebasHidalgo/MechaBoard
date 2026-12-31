"use client";

import { DiagnosisForm } from "../../../DiagnosisForm";
import { BASE } from "../../../data";
import { Shell } from "../../../Shell";
import { useActing } from "../../../store";

export function ShopDiagnosis({ n }: { n: number }) {
  const me = useActing(false);
  return (
    <Shell ids={[13, 14, 15, 5]}>
      <DiagnosisForm
        key={me.role}
        n={n}
        me={me}
        back={`${BASE}/ordenes/${n}`}
      />
    </Shell>
  );
}
