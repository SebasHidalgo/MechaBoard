"use client";

import { useId, useState } from "react";
import { Phone } from "@phosphor-icons/react/dist/ssr";
import { Badge } from "@/components/ui/badge";
import { phoneE164, phoneLine } from "@/lib/normalize";
import { useHydrated } from "@/lib/use-hydrated";

// A whole Costa Rican number, 2 or 4 first, as typed.
export const readsLandline = (typed: string) => {
  const e164 = phoneE164(typed);
  return !!e164 && phoneLine(e164) === "landline";
};

// «Número fijo» beside the phone's label while the number reads as a landline (F2-J3); it rises over the space above, so the field never moves.
export function LandlineTag({ landline }: { landline: boolean }) {
  return landline ? (
    <Badge size="sm" tail={false} icon={Phone} className="-mt-2">
      Número fijo
    </Badge>
  ) : null;
}

// «¿Este fijo tiene WhatsApp?» below the phone, a landline's alone: gone as the number stops being one, and back unticked; with JavaScript off, always there and said so (in <noscript>: a field the scripts then remove would read as a change to KeptForm).
export function LandlineWhatsapp({
  landline,
  defaultChecked,
  onChecked,
}: {
  landline: boolean;
  defaultChecked: boolean;
  onChecked?: (checked: boolean) => void;
}) {
  const live = useHydrated();
  const hint = useId();
  const [left, setLeft] = useState(false);
  if (!landline && !left) setLeft(true);
  if (landline)
    return (
      <Mark
        defaultChecked={defaultChecked && !left}
        onChecked={onChecked}
        hint={live ? undefined : hint}
        off
      />
    );
  return (
    !live && (
      <noscript>
        <Mark defaultChecked={false} hint={hint} />
      </noscript>
    )
  );
}

// With a hint's id, «Solo cuenta si…» under it, as its description; `off`, only where JavaScript is off, since a landline typed shows the box itself and the scripts move nothing (F2-J5).
function Mark({
  defaultChecked,
  onChecked,
  hint,
  off = false,
}: {
  defaultChecked: boolean;
  onChecked?: (checked: boolean) => void;
  hint?: string;
  off?: boolean;
}) {
  const line = hint && (
    <p id={hint} className="text-app-label text-ink-muted">
      Solo cuenta si el teléfono es fijo: empieza con 2 o 4.
    </p>
  );
  return (
    <div className="grid gap-1.5">
      <label className="flex min-h-13 cursor-pointer items-center gap-3 rounded-control border-2 border-border-subtle bg-surface-paper px-3.5 py-2 has-checked:border-border-strong">
        <input
          type="checkbox"
          name="landlineWhatsapp"
          defaultChecked={defaultChecked}
          onChange={(e) => onChecked?.(e.currentTarget.checked)}
          aria-describedby={hint}
          className="size-6 min-h-0 shrink-0 cursor-pointer accent-ink"
        />
        <span className="font-bold">¿Este fijo tiene WhatsApp?</span>
      </label>
      {line && (off ? <noscript>{line}</noscript> : line)}
    </div>
  );
}
