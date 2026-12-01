"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { fields } from "@/lib/use-action";
import { cn } from "@/lib/utils";
import type { Role } from "@/shared/permissions";
import { handOverAction } from "../actions";
import { Chevron } from "./Chevron";
import { selectClass, type Option } from "./styles";
import { Notice } from "@/components/ui/notice";

// Handing the shop over to another member, who becomes its owner.
export function HandOver({
  shopId,
  members,
  stayOptions,
}: {
  shopId: string;
  members: { membershipId: string; name: string }[];
  stayOptions: Option[];
}) {
  const [picked, setPicked] = useState(members[0]?.membershipId ?? "");
  // The list can change under it (someone left): then the first person still in it.
  const target = members.some((m) => m.membershipId === picked)
    ? picked
    : (members[0]?.membershipId ?? "");
  const [stayAs, setStayAs] = useState<Role>(stayOptions[0]?.value ?? "admin");
  const [asking, setAsking] = useState(false);
  const who = members.find((m) => m.membershipId === target)?.name ?? "";
  const stayLabel = stayOptions.find((o) => o.value === stayAs)?.label ?? "";
  if (members.length === 0)
    return (
      <Notice>
        Para traspasar el taller, primero invite a la persona que lo va a
        recibir.
      </Notice>
    );
  return (
    <div className="grid gap-3">
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="grid gap-1.5 text-app-label font-semibold">
          Nuevo dueño o dueña
          <span className="relative block">
            <select
              value={target}
              onChange={(e) => setPicked(e.target.value)}
              className={cn(selectClass, "font-normal")}
            >
              {members.map((m) => (
                <option key={m.membershipId} value={m.membershipId}>
                  {m.name}
                </option>
              ))}
            </select>
            <Chevron />
          </span>
        </label>
        <label className="grid gap-1.5 text-app-label font-semibold">
          Usted queda como
          <span className="relative block">
            <select
              value={stayAs}
              onChange={(e) => setStayAs(e.target.value as Role)}
              className={cn(selectClass, "font-normal")}
            >
              {stayOptions.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
            <Chevron />
          </span>
        </label>
      </div>
      <Button
        type="button"
        variant="outline"
        onClick={(e) => (e.currentTarget.focus(), setAsking(true))}
        className="justify-self-start border-danger text-danger hover:bg-surface-raised"
      >
        Traspasar el taller
      </Button>
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title={`¿Traspasar el taller a ${who}?`}
        description={`${who} pasa a ser dueño del taller y usted queda como ${stayLabel}. Solo ${who} podrá devolverle el taller.`}
        confirmLabel="Sí, traspasar"
        destructive
        onConfirm={() =>
          handOverAction(fields({ shopId, membershipId: target, stayAs }))
        }
        success={`Taller traspasado a ${who}.`}
      />
    </div>
  );
}
