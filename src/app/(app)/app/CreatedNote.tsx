"use client";

import { CircleCheck, X } from "lucide-react";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

// "Listo": shown once, right after the server created this shop (?creado=<id>), on whichever page
// the person lands. The address drops the parameter at once, so a reload or a later visit never
// shows it again.
export function CreatedNote({
  shopId,
  shopName,
}: {
  shopId: string;
  shopName: string;
}) {
  const params = useSearchParams();
  const pathname = usePathname();
  // Read once, where the person landed: taking the parameter off the address must not hide it,
  // and the next page in the app no longer shows it.
  const [landing] = useState(() => ({
    created: params.get("creado") === shopId,
    pathname,
  }));
  const [closed, setClosed] = useState(false);
  // Gone for good once the person moves on, even back to the same page.
  if (!closed && pathname !== landing.pathname) setClosed(true);
  useEffect(() => {
    if (!landing.created) return;
    const url = new URL(window.location.href);
    url.searchParams.delete("creado");
    window.history.replaceState(null, "", url);
  }, [landing.created]);
  if (!landing.created || closed || pathname !== landing.pathname) return null;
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
