"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Email } from "@/components/ui/email";
import { initials } from "@/lib/initials";
import { leavesOrders } from "@/lib/orders";
import { fields } from "@/lib/use-action";
import { cn } from "@/lib/utils";
import { TARGET_ROW } from "@/components/ui/trail-text";
import type { Role } from "@/shared/permissions";
import { describeRoleChange } from "@/shared/roles";
import { changeRoleAction, removeMemberAction } from "../actions";
import { Select } from "@/components/ui/select";
import { leaving, type Option } from "./styles";

// One member: name, role and contacts, the role select (confirmed before it applies) and "Quitar".
export function MemberRow({
  shopId,
  membershipId,
  profileId,
  name,
  role,
  roleLabel,
  options,
  canRemove,
  openOrders,
  self,
  phone,
  email,
}: {
  shopId: string;
  membershipId: string;
  profileId: string;
  name: string;
  role: Role;
  roleLabel: string;
  options: Option[];
  canRemove: boolean;
  // Left without a mechanic if they go (docs/f3.md, R16).
  openOrders: number;
  self: boolean;
  phone: string | null;
  email: string | null;
}) {
  // What the row showed as a dialog opened: its words, and the role its action sends, whatever lands under it (docs/realtime.md, rule 6).
  const [chosen, setChosen] = useState<{
    to: Role;
    from: Role;
    fromLabel: string;
  } | null>(null);
  const [asking, setAsking] = useState<Role | null>(null);
  const [gone, setGone] = useState(false);
  const chosenLabel = options.find((o) => o.value === chosen?.to)?.label ?? "";
  const diff = chosen ? describeRoleChange(chosen.from, chosen.to) : null;
  return (
    <li
      // A history's link to this person lands here, and the row says so (F2-E2, Group 4).
      id={`persona-${profileId}`}
      data-live-key={membershipId}
      data-leaving={gone || undefined}
      className={cn(
        "grid grid-rows-[1fr] px-4 py-3.5",
        TARGET_ROW,
        gone && leaving,
      )}
    >
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-3 overflow-hidden md:grid-cols-[minmax(0,1fr)_13rem_5.5rem] md:gap-x-4">
        <div className="col-span-2 flex min-w-0 items-start gap-3 md:col-span-1">
          <span
            aria-hidden="true"
            className={cn(
              "grid size-11 shrink-0 place-items-center rounded-pill border-2 border-border-strong font-display text-app-field font-extrabold",
              self ? "bg-surface-inverse text-ink-inverse" : "bg-surface-paper",
            )}
          >
            {initials(name)}
          </span>
          <div className="min-w-0 pt-0.5">
            <p className="font-display text-app-heading font-extrabold">
              {name}
              {self && (
                <span className="ml-2 font-sans text-app-label font-semibold text-ink-muted">
                  (usted)
                </span>
              )}
            </p>
            {(phone || email) && (
              <p className="mt-1 grid gap-0.5 text-app-label text-ink-muted">
                {phone && <span className="numeric">{phone}</span>}
                {email && <Email address={email} />}
              </p>
            )}
          </div>
        </div>
        {options.length > 0 ? (
          <div className="min-w-0">
            <Select
              id={`rol-${membershipId}`}
              aria-label={`Rol de ${name}`}
              placeholder={roleLabel}
              options={[{ value: role, label: roleLabel }, ...options]}
              value={chosen?.to ?? role}
              onValue={(v) =>
                setChosen(
                  v === role
                    ? null
                    : { to: v as Role, from: role, fromLabel: roleLabel },
                )
              }
              // A choice opens its confirmation: the focus goes there.
              advance={false}
              className="min-h-tap"
            />
          </div>
        ) : (
          <p className="text-app-label font-bold md:px-1">{roleLabel}</p>
        )}
        <div className="justify-self-end">
          {canRemove && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-label={`Quitar a ${name} del taller`}
              onClick={(e) => (e.currentTarget.focus(), setAsking(role))}
              className="px-3 text-danger"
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
        description={`${name} pasa de ${chosen?.fromLabel ?? roleLabel} a ${chosenLabel}.`}
        confirmLabel="Sí, cambiar"
        destructive={!!diff && diff.losses.length > 0}
        eyebrow={
          diff && diff.losses.length > 0 ? "Pierde permisos" : "Cambio de rol"
        }
        onConfirm={() =>
          changeRoleAction(
            fields({
              shopId,
              membershipId,
              role: chosen?.to ?? role,
              from: chosen?.from ?? role,
            }),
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
        open={asking !== null}
        onOpenChange={(o) => !o && setAsking(null)}
        title={`¿Quitar a ${name} del taller?`}
        description={`${name} deja de ver el taller en cuanto confirme. Para volver, alguien tendrá que invitarle de nuevo.${leavesOrders(name, openOrders)}`}
        confirmLabel="Sí, quitar"
        destructive
        eyebrow="Sale del taller"
        onConfirm={() =>
          removeMemberAction(
            fields({ shopId, membershipId, from: asking ?? role }),
          )
        }
        success={`${name} ya no está en el taller.`}
        onSuccess={() => setGone(true)}
      />
    </li>
  );
}
