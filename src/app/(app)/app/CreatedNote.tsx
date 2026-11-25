"use client";

import { CircleCheck, X } from "lucide-react";
import { useEffect, useState } from "react";

// "Listo": shown once, right after the server created this shop (/app?creado=<id>). The address
// drops the parameter at once, so a reload or a later visit never shows it again.
export function CreatedNote({ shopName }: { shopName: string }) {
  const [closed, setClosed] = useState(false);
  useEffect(() => window.history.replaceState(null, "", "/app"), []);
  if (closed) return null;
  return (
    <div
      role="status"
      className="mb-6 flex items-start gap-3 rounded-panel border-3 border-success bg-surface-raised p-4"
    >
      <CircleCheck
        aria-hidden="true"
        strokeWidth={2.5}
        className="mt-0.5 size-6 shrink-0 text-success"
      />
      <p className="flex-1">
        <b>Listo: «{shopName}» quedó creado.</b> Usted es el dueño.
      </p>
      <button
        type="button"
        onClick={() => setClosed(true)}
        aria-label="Cerrar aviso"
        className="-m-2 grid size-tap shrink-0 cursor-pointer place-items-center rounded-control focus-visible:outline-3 focus-visible:outline-focus"
      >
        <X aria-hidden="true" strokeWidth={2.5} className="size-5" />
      </button>
    </div>
  );
}
