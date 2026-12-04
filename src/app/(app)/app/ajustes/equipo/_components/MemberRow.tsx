"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { fields } from "@/lib/use-action";
import { cn } from "@/lib/utils";
import type { Role } from "@/shared/permissions";
import { describeRoleChange } from "@/shared/roles";
import { changeRoleAction, removeMemberAction } from "../actions";
import { Chevron } from "./Chevron";
import { leaving, selectClass, type Option } from "./styles";

// One member: name, role and contacts, the role select (confirmed before it applies) and "Quitar".
export function MemberRow({
  shopId,
  membershipId,
  name,
  role,
  roleLabel,
  options,
  canRemove,
  self,
  phone,
  email,
}: {
  shopId: string;
  membershipId: string;
  name: string;
  role: Role;
  roleLabel: string;
  options: Option[];
  canRemove: boolean;
  self: boolean;
  phone: string | null;
  email: string | null;
}) {
  const [chosen, setChosen] = useState<Role | null>(null);
  const [asking, setAsking] = useState(false);
  const [gone, setGone] = useState(false);
  const chosenLabel = options.find((o) => o.value === chosen)?.label ?? "";
  const diff = chosen ? describeRoleChange(role, chosen) : null;
  return (
    <li
      data-leaving={gone || undefined}
      className={cn(
        "grid grid-rows-[1fr] p-4",
        leaving,
        gone && "grid-rows-[0fr] border-transparent p-0 opacity-0",
      )}
    >
      <div className="grid gap-3 overflow-hidden sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
        <div className="min-w-0">
          <p className="truncate font-display text-app-title font-black font-stretch-88%">
            {name}
            {self && (
              <span className="ml-2 font-sans text-app-label font-semibold text-ink-muted">
                (usted)
              </span>
            )}
          </p>
          {options.length === 0 && (
            <p className="mt-1 text-app-label font-semibold text-ink-muted">
              {roleLabel}
            </p>
          )}
          {(phone || email) && (
            <p className="mt-1 flex flex-wrap gap-x-3 text-app-label text-ink-muted">
              {phone && <span className="numeric">{phone}</span>}
              {email && <span className="min-w-0 break-all">{email}</span>}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {options.length > 0 && (
            <span className="relative block">
              <select
                aria-label={`Rol de ${name}`}
                value={chosen ?? role}
                onChange={(e) => setChosen(e.target.value as Role)}
                className={selectClass}
              >
                <option value={role}>{roleLabel}</option>
                {options.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
              <Chevron />
            </span>
          )}
          {canRemove && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-label={`Quitar a ${name} del taller`}
              onClick={(e) => (e.currentTarget.focus(), setAsking(true))}
              className="px-2 text-danger"
            >
              Quitar
            </Button>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={chosen !== null}
        // Cancelling puts the select back where it was.
        onOpenChange={(o) => !o && setChosen(null)}
        title={`Cambiar el rol de ${name}`}
        description={`${name} pasa de ${roleLabel} a ${chosenLabel}.`}
        confirmLabel="Sí, cambiar"
        destructive={!!diff && diff.losses.length > 0}
        eyebrow={
          diff && diff.losses.length > 0 ? "Pierde permisos" : "Cambio de rol"
        }
        onConfirm={() =>
          changeRoleAction(
            fields({ shopId, membershipId, role: chosen ?? role, from: role }),
          )
        }
        success={`Rol de ${name} cambiado.`}
      >
        {diff && (
          <div className="grid gap-2 text-app-label">
            {diff.gains.length > 0 && (
              <p>
                <b>Podrá</b> {diff.gains.join(", ")}.
              </p>
            )}
            {diff.losses.length > 0 && (
              <p>
                <b>Dejará de poder</b> {diff.losses.join(", ")}.
              </p>
            )}
            {diff.gains.length === 0 && diff.losses.length === 0 && (
              <p>Sus permisos no cambian; solo el nombre del rol.</p>
            )}
          </div>
        )}
      </ConfirmDialog>

      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title={`¿Quitar a ${name} del taller?`}
        description={`${name} deja de ver el taller en cuanto confirme. Para volver, alguien tendrá que invitarle de nuevo.`}
        confirmLabel="Sí, quitar"
        destructive
        eyebrow="Sale del taller"
        onConfirm={() =>
          removeMemberAction(fields({ shopId, membershipId, from: role }))
        }
        success={`${name} ya no está en el taller.`}
        onSuccess={() => setGone(true)}
      />
    </li>
  );
}
