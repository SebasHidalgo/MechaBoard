"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useHydrated } from "@/lib/use-hydrated";

const Place = createContext<HTMLElement | null | undefined>(undefined);

/** A screen with something to press after its form (Recibir's «Descartar recepción»): what arrives while someone works is said after all of it. */
export function NoticePlace({ children }: { children: ReactNode }) {
  const [place, setPlace] = useState<HTMLElement | null>(null);
  return (
    <Place value={place}>
      {children}
      <div ref={setPlace} role="status" className="empty:hidden" />
    </Place>
  );
}

/** A notice that arrives on its own (someone else saved): it moves nothing a person presses or writes in, so it goes last (docs/forms.md, "Someone else's save"). One the server drew stays where it was read. */
export function ArrivingNotice({ children }: { children: ReactNode }) {
  const place = useContext(Place);
  const live = useHydrated();
  const [drawn, setDrawn] = useState(!live && !!children);
  if (drawn && !children) setDrawn(false);
  if (place === undefined || drawn)
    return (
      <div role="status" className="empty:hidden">
        {children}
      </div>
    );
  return place && createPortal(children, place);
}
