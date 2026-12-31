"use client";

import { DiagnosisForm } from "../../../../DiagnosisForm";
import { BASE } from "../../../../data";
import { DeviceShell } from "../../../../DeviceShell";
import { useActing } from "../../../../store";

export function DeviceDiagnosis({ n }: { n: number }) {
  const me = useActing(true);
  return (
    <DeviceShell ids={[13, 15, 14, 20]} inside>
      <div className="mx-auto max-w-5xl">
        <DiagnosisForm n={n} me={me} back={`${BASE}/taller/ordenes/${n}`} />
      </div>
    </DeviceShell>
  );
}
