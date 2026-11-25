"use client";

import { CircleCheck, X } from "lucide-react";
import { useState, useSyncExternalStore } from "react";

const CREATED_KEY = "llave.created";

// CreateShop writes "<time>|<name>" on submit; the note shows for a minute after that, until closed.
export const rememberCreated = (name: string) =>
  sessionStorage.setItem(CREATED_KEY, `${Date.now()}|${name}`);
const read = () => sessionStorage.getItem(CREATED_KEY);
const subscribe = () => () => {};

// "Listo": shown right after the shop with this name was created.
export function CreatedNote({ shopName }: { shopName: string }) {
  const raw = useSyncExternalStore(subscribe, read, () => null);
  const [since] = useState(() => Date.now() - 60_000);
  const [closed, setClosed] = useState(false);
  const cut = raw?.indexOf("|") ?? -1;
  const at = raw && cut > 0 ? Number(raw.slice(0, cut)) : 0;
  const name = raw && cut > 0 ? raw.slice(cut + 1) : "";
  if (closed || name !== shopName || at < since) return null;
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
        onClick={() => {
          sessionStorage.removeItem(CREATED_KEY);
          setClosed(true);
        }}
        aria-label="Cerrar aviso"
        className="-m-2 grid size-tap shrink-0 cursor-pointer place-items-center rounded-control focus-visible:outline-3 focus-visible:outline-focus"
      >
        <X aria-hidden="true" strokeWidth={2.5} className="size-5" />
      </button>
    </div>
  );
}
