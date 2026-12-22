"use client";

import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { fields } from "@/lib/use-action";
import type { Role } from "@/shared/permissions";
import { handOverAction } from "../actions";
import { FieldError } from "@/components/ui/field-error";
import { Select } from "@/components/ui/select";
import type { Option } from "./styles";
import { Notice } from "@/components/ui/notice";

// `owner`: "dueño" or "dueña", as that person writes it.
type Member = { membershipId: string; name: string; owner: string };

// Handing the shop over to another member, who becomes its owner.
export function HandOver({
  shopId,
  members,
  stayOptions,
}: {
  shopId: string;
  members: Member[];
  stayOptions: Option[];
}) {
  // Both start empty (docs/forms.md, "One select"); someone who left meanwhile is no choice.
  const uid = useId();
  const id = (name: string) => `${uid}-${name}`;
  const [picked, setPicked] = useState("");
  const target = members.some((m) => m.membershipId === picked) ? picked : "";
  const [stayAs, setStayAs] = useState<Role | "">("");
  const [missing, setMissing] = useState(false);
  // The dialog is about the person it was opened for: gone from the list, it closes, never moves on.
  const [asking, setAsking] = useState<Member | null>(null);
  const open =
    !!asking && members.some((m) => m.membershipId === asking.membershipId);
  const who = asking?.name ?? "";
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
      <div className="grid gap-x-3 gap-y-4 sm:grid-cols-2">
        <div className="grid content-start gap-1.5">
          <label
            id={id("to-label")}
            htmlFor={id("to")}
            className="text-app-label font-semibold"
          >
            Quién recibe el taller
          </label>
          <Select
            id={id("to")}
            labelId={id("to-label")}
            placeholder="Elija a quién"
            options={members.map((m) => ({
              value: m.membershipId,
              label: m.name,
            }))}
            value={target}
            onValue={setPicked}
            invalid={missing && !target}
            describedBy={missing && !target ? id("to-error") : undefined}
          />
          {missing && !target && (
            <FieldError id={id("to-error")}>
              Elija a quién le traspasa el taller.
            </FieldError>
          )}
        </div>
        <div className="grid content-start gap-1.5">
          <label
            id={id("stay-label")}
            htmlFor={id("stay")}
            className="text-app-label font-semibold"
          >
            Usted queda como
          </label>
          <Select
            id={id("stay")}
            labelId={id("stay-label")}
            placeholder="Elija su rol"
            options={stayOptions}
            value={stayAs}
            onValue={(v) => setStayAs(v as Role | "")}
            invalid={missing && !stayAs}
            describedBy={missing && !stayAs ? id("stay-error") : undefined}
          />
          {missing && !stayAs && (
            <FieldError id={id("stay-error")}>
              Elija el rol con que usted se queda.
            </FieldError>
          )}
        </div>
      </div>
      <Button
        type="button"
        variant="outline"
        onClick={(e) => {
          e.currentTarget.focus();
          setMissing(!target || !stayAs);
          if (target && stayAs)
            setAsking(members.find((m) => m.membershipId === target) ?? null);
        }}
        className="w-full border-danger text-danger hover:bg-surface-raised sm:w-auto sm:justify-self-start"
      >
        Traspasar el taller
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={(o) => !o && setAsking(null)}
        title={`¿Traspasar el taller a ${who}?`}
        description={`${who} pasa a ser ${asking?.owner ?? "dueño"} del taller y usted queda como ${stayLabel.toLowerCase()}. Solo ${who} podrá devolverle el taller.`}
        confirmLabel="Sí, traspasar"
        destructive
        eyebrow="Cambia quién manda"
        onConfirm={() =>
          handOverAction(
            fields({
              shopId,
              membershipId: asking?.membershipId ?? "",
              stayAs,
            }),
          )
        }
        success={`Taller traspasado a ${who}.`}
      />
    </div>
  );
}
